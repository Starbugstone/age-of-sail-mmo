<?php

declare(strict_types=1);

namespace App\Presence;

use App\Entity\User;
use Doctrine\DBAL\Connection;

/**
 * DBAL access to player_presence. All times are UTC milliseconds. A row whose lease has
 * expired counts as offline in every read; the cron command deletes old rows later.
 *
 * @phpstan-type PresenceRow array{user_id: int, scene_id: string, x: float, z: float, heading_deg: float, speed_kn: float|null, reported_at_ms: int, lease_until_ms: int, revision: int, rejected_reports: int}
 * @phpstan-type LivePlayer array{userId: int, name: string, sceneId: string, x: float, z: float, headingDeg: float, speedKn: float|null, reportedAtMs: int, rejectedReports: int}
 */
final class PresenceStore
{
    public function __construct(private readonly Connection $db)
    {
    }

    /**
     * Runs $fn inside a transaction holding the player's row lock (or the gap lock for a new
     * row), so two tabs of one player cannot interleave their reports.
     *
     * @template T
     *
     * @param callable(PresenceRow|null): T $fn
     *
     * @return T
     */
    public function withLockedRow(int $userId, callable $fn): mixed
    {
        return $this->db->transactional(function () use ($userId, $fn) {
            $row = $this->db->fetchAssociative('SELECT * FROM player_presence WHERE user_id = ? FOR UPDATE', [$userId]);

            return $fn(false === $row ? null : self::row($row));
        });
    }

    /** @param PresenceRow $row */
    public function save(array $row): void
    {
        $this->db->executeStatement(
            'INSERT INTO player_presence (user_id, scene_id, x, z, heading_deg, speed_kn, reported_at_ms, lease_until_ms, revision, rejected_reports)
             VALUES (:user_id, :scene_id, :x, :z, :heading_deg, :speed_kn, :reported_at_ms, :lease_until_ms, :revision, :rejected_reports)
             ON DUPLICATE KEY UPDATE scene_id = VALUES(scene_id), x = VALUES(x), z = VALUES(z), heading_deg = VALUES(heading_deg),
               speed_kn = VALUES(speed_kn), reported_at_ms = VALUES(reported_at_ms), lease_until_ms = VALUES(lease_until_ms),
               revision = VALUES(revision), rejected_reports = VALUES(rejected_reports)',
            $row,
        );
    }

    public function remove(User $user): void
    {
        if (null !== $user->getId()) {
            $this->db->executeStatement('DELETE FROM player_presence WHERE user_id = ?', [$user->getId()]);
        }
    }

    /** @return PresenceRow|null */
    public function find(int $userId, int $nowMs): ?array
    {
        $row = $this->db->fetchAssociative('SELECT * FROM player_presence WHERE user_id = ? AND lease_until_ms > ?', [$userId, $nowMs]);

        return false === $row ? null : self::row($row);
    }

    /**
     * Players whose lease is live, nearest-to-expiry last. Bounded by $limit.
     *
     * @return list<LivePlayer>
     */
    public function live(int $nowMs, int $limit): array
    {
        $rows = $this->db->fetchAllAssociative(
            'SELECT p.*, u.display_name FROM player_presence p JOIN user_account u ON u.id = p.user_id
             WHERE p.lease_until_ms > ? ORDER BY u.display_name LIMIT '.max(1, $limit),
            [$nowMs],
        );

        return array_map(static function (array $r): array {
            $row = self::row($r);

            return [
                'userId' => $row['user_id'],
                'name' => (string) $r['display_name'],
                'sceneId' => $row['scene_id'],
                'x' => $row['x'],
                'z' => $row['z'],
                'headingDeg' => $row['heading_deg'],
                'speedKn' => $row['speed_kn'],
                'reportedAtMs' => $row['reported_at_ms'],
                'rejectedReports' => $row['rejected_reports'],
            ];
        }, $rows);
    }

    /** @return array{online: int, atSea: int} */
    public function countLive(int $nowMs): array
    {
        $row = $this->db->fetchAssociative(
            "SELECT COUNT(*) AS online, COALESCE(SUM(scene_id LIKE 'sea:%'), 0) AS at_sea FROM player_presence WHERE lease_until_ms > ?",
            [$nowMs],
        );

        return ['online' => (int) ($row['online'] ?? 0), 'atSea' => (int) ($row['at_sea'] ?? 0)];
    }

    public function deleteExpiredBefore(int $cutoffMs): int
    {
        return (int) $this->db->executeStatement('DELETE FROM player_presence WHERE lease_until_ms < ?', [$cutoffMs]);
    }

    /**
     * @param array<string, mixed> $r
     *
     * @return PresenceRow
     */
    private static function row(array $r): array
    {
        return [
            'user_id' => (int) $r['user_id'],
            'scene_id' => (string) $r['scene_id'],
            'x' => (float) $r['x'],
            'z' => (float) $r['z'],
            'heading_deg' => (float) $r['heading_deg'],
            'speed_kn' => null === $r['speed_kn'] ? null : (float) $r['speed_kn'],
            'reported_at_ms' => (int) $r['reported_at_ms'],
            'lease_until_ms' => (int) $r['lease_until_ms'],
            'revision' => (int) $r['revision'],
            'rejected_reports' => (int) $r['rejected_reports'],
        ];
    }
}
