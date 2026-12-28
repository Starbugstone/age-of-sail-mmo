<?php

declare(strict_types=1);

namespace App\Movement;

use Doctrine\DBAL\Connection;

/**
 * DBAL access to movement_voyage, one row per captain's ship
 * (docs/movement-sync.md#offline-voyages). Only the owner's own requests lock a row, always
 * after the captain's movement_actor row. Observers read without locks.
 *
 * @phpstan-import-type Waypoint from VoyageCourse
 *
 * @phpstan-type VoyageRow array{offline_refusal?:string|null,last_challenge_ms?:int|null,actor_id: int, scene_id: string, rev: int, status: string, waypoints: list<Waypoint>, sails: string, hull_id: string, load_permille: int, refits: int, t0_ms: int, start_pose: Pose|null, checkpoint: VoyageCheckpoint|null, arrived_at_ms: int|null, plan_epoch: int, rev_base: int, rev_step: int, away_sailed_m: float, command_id: string, command_hash: string, command_answer: array<string, mixed>|null, visible_until_ms: int, min_x: int, max_x: int, min_z: int, max_z: int, updated_at_ms: int}
 * @phpstan-type AwayCandidate array{voyage: VoyageRow, name: string, hullId: string, refits: int, epoch: int, revision: int, plan: Plan, leaseUntilMs: int}
 */
final class VoyageStore
{
    public const IDLE = 'idle';
    public const SAILING = 'sailing';
    public const ARRIVED = 'arrived';
    public const STOPPED = 'stopped';
    public const CANCELLED = 'cancelled';

    public function __construct(private readonly Connection $db)
    {
    }

    /**
     * Locked read inside the caller's transaction, taken after the movement_actor row
     * (docs/movement-sync.md#voyage-locks).
     *
     * @return VoyageRow|null
     */
    public function lock(int $actorId): ?array
    {
        $row = $this->db->fetchAssociative('SELECT * FROM movement_voyage WHERE actor_id = ? FOR UPDATE', [$actorId]);

        return false === $row ? null : self::row($row);
    }

    /**
     * The owner already holds movement_actor. A missing-key FOR UPDATE would gap-lock
     * unrelated fresh captains attempting a first movement_voyage insert together.
     *
     * @return VoyageRow|null
     */
    public function lockOnJoin(int $actorId): ?array
    {
        return $this->db->fetchOne('SELECT 1 FROM movement_voyage WHERE actor_id = ?', [$actorId]) ? $this->lock($actorId) : null;
    }

    /**
     * Plain read without locks, for the owner's captains page.
     *
     * @return VoyageRow|null
     */
    public function find(int $actorId): ?array
    {
        $row = $this->db->fetchAssociative('SELECT * FROM movement_voyage WHERE actor_id = ?', [$actorId]);

        return false === $row ? null : self::row($row);
    }

    /** @param VoyageRow $row */
    public function save(array $row): void
    {
        $columns = array_keys($row);
        $this->db->executeStatement(
            'INSERT INTO movement_voyage ('.implode(', ', $columns).') VALUES (:'.implode(', :', $columns).')
             ON DUPLICATE KEY UPDATE '.implode(', ', array_map(static fn (string $c): string => $c.' = VALUES('.$c.')', array_filter($columns, static fn (string $c): bool => 'actor_id' !== $c))),
            [
                ...$row,
                'waypoints' => json_encode($row['waypoints'], \JSON_THROW_ON_ERROR | \JSON_PRESERVE_ZERO_FRACTION),
                'start_pose' => null === $row['start_pose'] ? null : json_encode($row['start_pose']->toArray(), \JSON_THROW_ON_ERROR | \JSON_PRESERVE_ZERO_FRACTION),
                'checkpoint' => null === $row['checkpoint'] ? null : json_encode($row['checkpoint']->toArray(), \JSON_THROW_ON_ERROR | \JSON_PRESERVE_ZERO_FRACTION),
                'command_answer' => null === $row['command_answer'] ? null : json_encode($row['command_answer'], \JSON_THROW_ON_ERROR | \JSON_PRESERVE_ZERO_FRACTION),
            ],
        );
    }

    /** Narrow only the roster index after an observer sees arrival. Never overwrite a new course or lease. */
    public function endVisibility(int $actorId, int $rev, int $epoch, int $until): void
    {
        $this->db->executeStatement(
            'UPDATE movement_voyage SET visible_until_ms = ?
             WHERE actor_id = ? AND rev = ? AND plan_epoch = ? AND status = ? AND visible_until_ms > ?',
            [$until, $actorId, $rev, $epoch, self::SAILING, $until],
        );
    }

    /**
     * Away ships whose box overlaps the square of half-side $radius around (x, z), without
     * locks: scene and visible_until_ms from the index, then the box columns it carries. Only
     * rows whose movement lease has ended; live captains come from movement_actor. Guest rows never
     * have a voyage; the join on the account keeps them out regardless.
     *
     * @return list<AwayCandidate>
     */
    public function awayInScene(string $sceneId, int $nowMs, float $x, float $z, float $radius, int $limit, int $exceptActorId): array
    {
        if ($limit <= 0) {
            return [];
        }
        // Without the hint MariaDB can start with actor leases and sort the scene instead.
        $rows = $this->db->fetchAllAssociative(
            'SELECT voyage.*, a.hull_id AS actor_hull_id, a.refits AS actor_refits, a.epoch AS actor_epoch, a.revision AS actor_revision, a.plan AS actor_plan, a.lease_until_ms AS actor_lease_until_ms, COALESCE(c.name, u.display_name) AS display_name
             FROM movement_voyage v FORCE INDEX (idx_voyage_scene_visible)
             STRAIGHT_JOIN movement_voyage voyage ON voyage.actor_id = v.actor_id
             JOIN movement_actor a ON a.id = v.actor_id
             JOIN user_account u ON u.id = a.user_id
             LEFT JOIN captain c ON c.id = a.captain_id
             WHERE v.scene_id = ? AND v.visible_until_ms > ? AND v.min_x <= ? AND v.max_x >= ? AND v.min_z <= ? AND v.max_z >= ?
               AND a.scene_id = v.scene_id AND a.lease_until_ms <= ? AND a.guest_key IS NULL AND v.actor_id <> ?
             ORDER BY v.visible_until_ms DESC, v.min_x DESC, v.max_x DESC, v.min_z DESC, v.max_z DESC, v.actor_id DESC LIMIT '.$limit,
            [$sceneId, $nowMs, (int) ceil($x + $radius), (int) floor($x - $radius), (int) ceil($z + $radius), (int) floor($z - $radius), $nowMs, $exceptActorId],
        );

        return array_map(static fn (array $r): array => [
            'voyage' => self::row($r),
            'name' => (string) $r['display_name'],
            'hullId' => (string) $r['actor_hull_id'],
            'refits' => (int) $r['actor_refits'],
            'epoch' => (int) $r['actor_epoch'],
            'revision' => (int) $r['actor_revision'],
            'plan' => Plan::fromArray(Json::decode((string) $r['actor_plan'])),
            'leaseUntilMs' => (int) $r['actor_lease_until_ms'],
        ], $rows);
    }

    /**
     * The voyage a row describes, or null for a row without one.
     *
     * @param VoyageRow $row
     */
    public static function course(array $row): ?VoyageCourse
    {
        if (null === $row['start_pose'] || [] === $row['waypoints'] || \in_array($row['status'], [self::IDLE, self::CANCELLED], true)) {
            return null;
        }

        return new VoyageCourse($row['actor_id'], $row['scene_id'], $row['rev'], $row['t0_ms'], $row['start_pose'], $row['waypoints'], $row['sails'], $row['hull_id'], $row['load_permille'], $row['refits']);
    }

    /**
     * @param array<string, mixed> $r
     *
     * @return VoyageRow
     */
    private static function row(array $r): array
    {
        $pose = null === $r['start_pose'] ? null : Json::decode((string) $r['start_pose']);
        $waypoints = array_map(static function (mixed $w): array {
            $w = Json::arr($w);

            return ['x' => Json::float($w['x'] ?? null), 'z' => Json::float($w['z'] ?? null)];
        }, array_values(Json::arr(json_decode((string) $r['waypoints'], true, 8, \JSON_THROW_ON_ERROR))));

        return [
            'offline_refusal' => null === $r['offline_refusal'] ? null : (string) $r['offline_refusal'],
            'last_challenge_ms' => null === $r['last_challenge_ms'] ? null : (int) $r['last_challenge_ms'],
            'actor_id' => (int) $r['actor_id'],
            'scene_id' => (string) $r['scene_id'],
            'rev' => (int) $r['rev'],
            'status' => (string) $r['status'],
            'waypoints' => $waypoints,
            'sails' => (string) $r['sails'],
            'hull_id' => (string) $r['hull_id'],
            'load_permille' => (int) $r['load_permille'],
            'refits' => (int) $r['refits'],
            't0_ms' => (int) $r['t0_ms'],
            'start_pose' => null === $pose ? null : new Pose(Json::float($pose['x'] ?? null), Json::float($pose['z'] ?? null), Json::float($pose['h'] ?? null), Json::float($pose['v'] ?? null)),
            'checkpoint' => null === $r['checkpoint'] ? null : VoyageCheckpoint::fromArray(Json::decode((string) $r['checkpoint'])),
            'arrived_at_ms' => null === $r['arrived_at_ms'] ? null : (int) $r['arrived_at_ms'],
            'plan_epoch' => (int) $r['plan_epoch'],
            'rev_base' => (int) $r['rev_base'],
            'rev_step' => (int) $r['rev_step'],
            'away_sailed_m' => (float) $r['away_sailed_m'],
            'command_id' => (string) $r['command_id'],
            'command_hash' => (string) $r['command_hash'],
            'command_answer' => null === $r['command_answer'] ? null : Json::decode((string) $r['command_answer']),
            'visible_until_ms' => (int) $r['visible_until_ms'],
            'min_x' => (int) $r['min_x'],
            'max_x' => (int) $r['max_x'],
            'min_z' => (int) $r['min_z'],
            'max_z' => (int) $r['max_z'],
            'updated_at_ms' => (int) $r['updated_at_ms'],
        ];
    }
}
