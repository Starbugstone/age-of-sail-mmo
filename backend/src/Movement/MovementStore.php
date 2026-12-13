<?php

declare(strict_types=1);

namespace App\Movement;

use Doctrine\DBAL\Connection;
use Doctrine\DBAL\Exception\DeadlockException;

/**
 * DBAL access to movement_actor, one row per captain. Times are UTC milliseconds. Only the
 * captain's own row is ever locked (docs/movement-sync.md#storage-locks-and-failure-cases).
 *
 * @phpstan-type MovementRow array{user_id: int, scene_id: string, hull_id: string, join_id: string, load_permille: int, epoch: int, revision: int, intent_seq: int, intent: Intent, plan: Plan, plan_end_ms: int, lease_until_ms: int, lease_renewed_ms: int, updated_at_ms: int}
 * @phpstan-type Candidate array{userId: int, name: string, hullId: string, plan: Plan}
 */
final class MovementStore
{
    /** Most rows one roster read considers, from the (scene_id, lease_until_ms) index. */
    public const CANDIDATE_LIMIT = 200;

    public function __construct(private readonly Connection $db)
    {
    }

    /**
     * Runs $fn inside a transaction holding the captain's row lock (or the gap lock for a first
     * join), so two tabs of one captain cannot interleave.
     *
     * @template T
     *
     * @param callable(MovementRow|null): T $fn
     *
     * @return T
     */
    public function withLockedRow(int $userId, callable $fn): mixed
    {
        // A first join takes a gap lock; two first joins can deadlock on their inserts. InnoDB
        // rolls one back, so retrying the whole transaction is safe.
        for ($attempt = 1;; ++$attempt) {
            try {
                return $this->db->transactional(function () use ($userId, $fn) {
                    return $fn($this->lock($userId));
                });
            } catch (DeadlockException $e) {
                if ($attempt >= 3) {
                    throw $e;
                }
            }
        }
    }

    /** Locked read inside the caller’s transaction.
     * @return MovementRow|null
     */
    public function lock(int $userId): ?array
    {
        $row = $this->db->fetchAssociative('SELECT * FROM movement_actor WHERE user_id = ? FOR UPDATE', [$userId]);

        return false === $row ? null : self::row($row);
    }

    /** @param MovementRow $row */
    public function save(array $row): void
    {
        $this->db->executeStatement(
            'INSERT INTO movement_actor (user_id, scene_id, hull_id, join_id, load_permille, epoch, revision, intent_seq, intent, plan, plan_end_ms, lease_until_ms, lease_renewed_ms, updated_at_ms)
             VALUES (:user_id, :scene_id, :hull_id, :join_id, :load_permille, :epoch, :revision, :intent_seq, :intent, :plan, :plan_end_ms, :lease_until_ms, :lease_renewed_ms, :updated_at_ms)
             ON DUPLICATE KEY UPDATE scene_id = VALUES(scene_id), hull_id = VALUES(hull_id), join_id = VALUES(join_id), load_permille = VALUES(load_permille), epoch = VALUES(epoch),
               revision = VALUES(revision), intent_seq = VALUES(intent_seq), intent = VALUES(intent), plan = VALUES(plan), plan_end_ms = VALUES(plan_end_ms),
               lease_until_ms = VALUES(lease_until_ms), lease_renewed_ms = VALUES(lease_renewed_ms), updated_at_ms = VALUES(updated_at_ms)',
            [
                ...$row,
                'intent' => json_encode($row['intent']->toArray(), \JSON_THROW_ON_ERROR),
                'plan' => json_encode($row['plan']->toArray(), \JSON_THROW_ON_ERROR),
            ],
        );
    }

    /**
     * Other captains in the scene with a live lease, longest lease first, without locks.
     *
     * @return list<Candidate>
     */
    public function liveInScene(string $sceneId, int $nowMs, int $exceptUserId): array
    {
        $rows = $this->db->fetchAllAssociative(
            'SELECT m.user_id, m.hull_id, m.plan, u.display_name FROM movement_actor m JOIN user_account u ON u.id = m.user_id
             WHERE m.scene_id = ? AND m.lease_until_ms > ? AND m.user_id <> ? ORDER BY m.lease_until_ms DESC LIMIT '.self::CANDIDATE_LIMIT,
            [$sceneId, $nowMs, $exceptUserId],
        );

        return array_map(static fn (array $r): array => [
            'userId' => (int) $r['user_id'],
            'name' => (string) $r['display_name'],
            'hullId' => (string) $r['hull_id'],
            'plan' => Plan::fromArray(Json::decode((string) $r['plan'])),
        ], $rows);
    }

    /**
     * @param array<string, mixed> $r
     *
     * @return MovementRow
     */
    private static function row(array $r): array
    {
        return [
            'user_id' => (int) $r['user_id'],
            'scene_id' => (string) $r['scene_id'],
            'hull_id' => (string) $r['hull_id'],
            'join_id' => (string) $r['join_id'],
            'load_permille' => (int) $r['load_permille'],
            'epoch' => (int) $r['epoch'],
            'revision' => (int) $r['revision'],
            'intent_seq' => (int) $r['intent_seq'],
            'intent' => Intent::fromArray(Json::decode((string) $r['intent'])),
            'plan' => Plan::fromArray(Json::decode((string) $r['plan'])),
            'plan_end_ms' => (int) $r['plan_end_ms'],
            'lease_until_ms' => (int) $r['lease_until_ms'],
            'lease_renewed_ms' => (int) $r['lease_renewed_ms'],
            'updated_at_ms' => (int) $r['updated_at_ms'],
        ];
    }
}
