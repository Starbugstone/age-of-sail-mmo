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
 * returns email, IP, intent sequence or session epoch columns.
 */
final class MovementWorldView
{
    public function __construct(private readonly Connection $db)
    {
    }

    /**
     * @param list<string> $sceneIds
     *
     * @return list<array{userId: int, name: string, hullId: string, sceneId: string, plan: array<string, mixed>, leaseUntilMs: int}>
     */
    public function live(array $sceneIds, int $nowMs, int $limit): array
    {
        if ([] === $sceneIds) {
            return [];
        }
        $rows = $this->db->fetchAllAssociative(
            'SELECT m.user_id, m.scene_id, m.hull_id, m.plan, m.lease_until_ms, u.display_name
             FROM movement_actor m JOIN user_account u ON u.id = m.user_id
             WHERE m.scene_id IN (?) AND m.lease_until_ms > ?
             ORDER BY u.display_name LIMIT '.max(1, $limit),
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
            $ships[] = [
                'userId' => (int) $r['user_id'],
                'name' => (string) $r['display_name'],
                'hullId' => (string) $r['hull_id'],
                'sceneId' => (string) $r['scene_id'],
                'plan' => $plan,
                'leaseUntilMs' => (int) $r['lease_until_ms'],
            ];
        }

        return $ships;
    }
}
