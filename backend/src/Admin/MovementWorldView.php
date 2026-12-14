<?php

declare(strict_types=1);

namespace App\Admin;

use Doctrine\DBAL\ArrayParameterType;
use Doctrine\DBAL\Connection;

/**
 * Read-only list of ships with a live movement lease, for the admin world view. It reads the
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
}
