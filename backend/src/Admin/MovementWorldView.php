<?php

declare(strict_types=1);

namespace App\Admin;

use Doctrine\DBAL\ArrayParameterType;
use Doctrine\DBAL\Connection;

/**
 * Read-only reads of ships with a live movement lease, for the admin world view, the overview's
 * online counts and the account page's presence box. A live lease is what "online" means: the
 * game renews it on every movement sync while a tab sails the shared sea, and it ends 35 s or so
 * after the tab closes, even while an offline voyage keeps the ship moving. It reads the
 * movement_actor table directly (docs/movement-sync.md#storage-locks-and-failure-cases) without
 * locks, so a row may be one write behind; each plan carries its own times, so that is harmless.
 * The query is bounded by the (scene_id, lease_until_ms) index range and a LIMIT, and it never
 * returns email, IP, intent sequence, session epoch or guest key columns. Guest ships come with
 * kind "guest", their label as name and no userId (docs/movement-sync.md#guests). An account
 * sailing several captains in several tabs shows one ship per captain (docs/captains.md#tabs).
 */
final class MovementWorldView
{
    public function __construct(private readonly Connection $db)
    {
    }

    /**
     * @param list<string> $sceneIds
     *
     * @return list<array{actorId: int, kind: 'captain'|'guest', userId: int|null, name: string, hullId: string, sceneId: string, plan: array<string, mixed>, leaseUntilMs: int}>
     */
    public function live(array $sceneIds, int $nowMs, int $limit): array
    {
        if ([] === $sceneIds) {
            return [];
        }
        $rows = $this->db->fetchAllAssociative(
            'SELECT m.id, m.user_id, m.guest_key, m.guest_label, m.scene_id, m.hull_id, m.plan, m.lease_until_ms, COALESCE(c.name, u.display_name) AS display_name
             FROM movement_actor m LEFT JOIN user_account u ON u.id = m.user_id LEFT JOIN captain c ON c.id = m.captain_id
             WHERE m.scene_id IN (?) AND m.lease_until_ms > ?
             ORDER BY m.guest_key IS NOT NULL, COALESCE(u.display_name, m.guest_label), m.id LIMIT '.max(1, $limit),
            [$sceneIds, $nowMs],
            [ArrayParameterType::STRING],
        );

        $ships = [];
        foreach ($rows as $r) {
            $plan = json_decode((string) $r['plan'], true);
            if (!\is_array($plan)) {
                continue;
            }
            /** @var array<string, mixed> $plan */
            $guest = null !== $r['guest_key'];
            $ships[] = [
                'actorId' => (int) $r['id'],
                'kind' => $guest ? 'guest' : 'captain',
                'userId' => $guest ? null : (int) $r['user_id'],
                'name' => (string) ($guest ? $r['guest_label'] : $r['display_name']),
                'hullId' => (string) $r['hull_id'],
                'sceneId' => (string) $r['scene_id'],
                'plan' => $plan,
                'leaseUntilMs' => (int) $r['lease_until_ms'],
            ];
        }

        return $ships;
    }

    /**
     * The account's captains with a live lease, by captain name. Read through the user_id index;
     * an account has at most a handful of captains, and the LIMIT bounds it anyway.
     *
     * @return list<array{captainName: string, sceneId: string, portId: string|null, leaseRenewedMs: int, leaseUntilMs: int}>
     */
    public function liveForUser(int $userId, int $nowMs): array
    {
        $rows = $this->db->fetchAllAssociative(
            'SELECT m.scene_id, m.town_walk, m.lease_renewed_ms, m.lease_until_ms, COALESCE(c.name, u.display_name) AS display_name
             FROM movement_actor m JOIN user_account u ON u.id = m.user_id LEFT JOIN captain c ON c.id = m.captain_id
             WHERE m.user_id = ? AND m.lease_until_ms > ?
             ORDER BY display_name, m.id LIMIT 50',
            [$userId, $nowMs],
        );

        return array_map(static function (array $r): array {
            $town = null === $r['town_walk'] ? null : json_decode((string) $r['town_walk'], true);
            $port = \is_array($town) && \is_string($town['port'] ?? null) ? $town['port'] : null;

            return [
                'captainName' => (string) $r['display_name'],
                'sceneId' => (string) $r['scene_id'],
                'portId' => $port,
                'leaseRenewedMs' => (int) $r['lease_renewed_ms'],
                'leaseUntilMs' => (int) $r['lease_until_ms'],
            ];
        }, $rows);
    }

    /**
     * Accounts and guests with a live lease in these scenes, from the (scene_id, lease_until_ms)
     * index range. An account counts once however many captains it sails; it is in port when
     * none of its live ships is out at sea (a docked ship keeps a town walk).
     *
     * @param list<string> $sceneIds
     *
     * @return array{online: int, atSea: int, guests: int}
     */
    public function countLive(array $sceneIds, int $nowMs): array
    {
        if ([] === $sceneIds) {
            return ['online' => 0, 'atSea' => 0, 'guests' => 0];
        }
        $row = $this->db->fetchAssociative(
            'SELECT COUNT(DISTINCT m.user_id) AS online,
                    COUNT(DISTINCT CASE WHEN m.town_walk IS NULL THEN m.user_id END) AS at_sea,
                    COUNT(m.guest_key) AS guests
             FROM movement_actor m WHERE m.scene_id IN (?) AND m.lease_until_ms > ?',
            [$sceneIds, $nowMs],
            [ArrayParameterType::STRING],
        ) ?: [];

        return ['online' => (int) ($row['online'] ?? 0), 'atSea' => (int) ($row['at_sea'] ?? 0), 'guests' => (int) ($row['guests'] ?? 0)];
    }
}
