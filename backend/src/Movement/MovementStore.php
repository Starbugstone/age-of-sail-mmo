<?php

declare(strict_types=1);

namespace App\Movement;

use App\Settings\GameSettings;
use Doctrine\DBAL\Connection;
use Doctrine\DBAL\Exception\DeadlockException;
use Doctrine\DBAL\Exception\UniqueConstraintViolationException;

/**
 * DBAL access to movement_actor, one row per captain (an account may have several) or guest session. Times are UTC
 * milliseconds. Ordinary movement locks only the caller's row. Bilateral notes and duel
 * commands take both actors in ascending captain order (docs/duels.md).
 *
 * @phpstan-type MovementRow array{hail_until_ms?:int|null,duel_id?:int|null,encounter_ms?:int|null,town_walk?:array<string,mixed>|null,id: int, user_id: int|null, captain_id?: int|null, guest_key: string|null, guest_label: string|null, removed_at_ms: int|null, scene_id: string, hull_id: string, join_id: string, load_permille: int, refits?: int, epoch: int, revision: int, intent_seq: int, intent: Intent, plan: Plan, anchored:bool, cast_ms:int|null, cast_ground?:string|null, fish_ready_ms:int|null, plan_end_ms: int, lease_until_ms: int, lease_renewed_ms: int, updated_at_ms: int}
 * @phpstan-type Candidate array{town:array<string,mixed>|null,actorId: int, kind: 'captain'|'guest', name: string, hullId: string, refits:int, plan: Plan, hailing: bool}
 */
final class MovementStore
{
    /** Most ships one roster read returns. */
    public const CANDIDATE_LIMIT = 200;

    /** Most live ships of a scene whose plans one read opens to find the near ones, longest lease first. */
    public const SCAN_LIMIT = 1000;

    /**
     * A ship is never this far from the start of its stored plan: at most a minute of sailing,
     * under 35 m/s. A position box widened by it leaves distant plans undecoded in the database.
     */
    public const PLAN_REACH_M = 5000.0;

    /** Live rows of a scene as m. The bound is taken from the (scene_id, lease_until_ms) index alone. Takes the scene and the time. */
    private const LIVE = '(SELECT id FROM movement_actor WHERE scene_id = ? AND lease_until_ms > ?
              ORDER BY lease_until_ms DESC LIMIT '.self::SCAN_LIMIT.') live JOIN movement_actor m ON m.id = live.id';

    /** Most expired guest rows one purge deletes, so a purge stays a short statement. */
    public const PURGE_LIMIT = 500;

    public function __construct(private readonly Connection $db)
    {
    }

    /**
     * Runs $fn inside a transaction holding the actor's row lock, so two tabs of one captain or
     * guest cannot interleave. The row is found by the unique captain_id or guest_key.
     *
     * With $create, a missing row is first inserted as an empty placeholder (lease 0, invisible
     * to rosters) so the plan can carry its actor id; $fn then receives null and that id. If $fn
     * throws, the transaction rolls the placeholder back. Without $create, $fn receives null and 0.
     *
     * @template T
     *
     * @param callable(MovementRow|null, int): T $fn
     *
     * @return T
     */
    public function withLockedRow(Actor $actor, callable $fn, bool $create = false, ?callable $first = null): mixed
    {
        // A first join takes a gap lock on the unique index; two first joins can deadlock on
        // their inserts, or the second can hit the first one's row.
        return $this->transactional(function () use ($actor, $fn, $create, $first) {
            if (null !== $first) {
                $first();
            }
            $row = $this->lockActor($actor);
            if (null !== $row) {
                return $fn($row, $row['id']);
            }
            if (!$create) {
                return $fn(null, 0);
            }
            $this->db->executeStatement(
                "INSERT INTO movement_actor (user_id, captain_id, guest_key, guest_label, scene_id, hull_id, join_id, load_permille, epoch, revision, intent_seq, intent, plan, plan_end_ms, lease_until_ms, lease_renewed_ms, updated_at_ms)
                 VALUES (?, ?, ?, ?, '', '', '', 0, 0, 0, 0, '{}', '{}', 0, 0, 0, 0)",
                [$actor->userId, $actor->captainId, $actor->guestKey, $actor->guestLabel],
            );

            return $fn(null, (int) $this->db->lastInsertId());
        });
    }

    /**
     * Runs $fn in a transaction, retried up to three times when InnoDB rolls it back on a
     * deadlock or a racing first insert of the same unique key: retrying the whole transaction
     * is then safe. Voyage commands use it to take the captain lock root before the actor row.
     *
     * @template T
     *
     * @param callable(): T $fn
     *
     * @return T
     */
    public function transactional(callable $fn): mixed
    {
        for ($attempt = 1;; ++$attempt) {
            try {
                return $this->db->transactional(static fn (): mixed => $fn());
            } catch (DeadlockException|UniqueConstraintViolationException $e) {
                if ($attempt >= 3) {
                    throw $e;
                }
            }
        }
    }

    /**
     * Writes the row the caller holds the lock on (see withLockedRow).
     *
     * @param MovementRow $row
     */
    public function save(array $row): void
    {
        $town = !$row['anchored'] && 'furled' === $row['intent']->sails && !$row['intent']->rowing ? ($row['town_walk'] ?? null) : null;
        $this->db->executeStatement(
            'UPDATE movement_actor SET town_walk = :town_walk, guest_label = :guest_label, removed_at_ms = :removed_at_ms, scene_id = :scene_id, hull_id = :hull_id, join_id = :join_id, load_permille = :load_permille,
               refits = :refits, epoch = :epoch, revision = :revision, intent_seq = :intent_seq, intent = :intent, plan = :plan, anchored=:anchored, cast_ms=:cast_ms, cast_ground=:cast_ground, fish_ready_ms=:fish_ready_ms,plan_end_ms = :plan_end_ms,
               lease_until_ms = :lease_until_ms, lease_renewed_ms = :lease_renewed_ms, updated_at_ms = :updated_at_ms
             WHERE id = :id',
            [
                'id' => $row['id'],
                'town_walk' => null === $town ? null : json_encode($town, JSON_THROW_ON_ERROR),
                'guest_label' => $row['guest_label'],
                'removed_at_ms' => $row['removed_at_ms'],
                'scene_id' => $row['scene_id'],
                'hull_id' => $row['hull_id'],
                'join_id' => $row['join_id'],
                'load_permille' => $row['load_permille'],
                'refits' => $row['refits'] ?? 0,
                'epoch' => $row['epoch'],
                'revision' => $row['revision'],
                'intent_seq' => $row['intent_seq'],
                'intent' => json_encode($row['intent']->toArray(), \JSON_THROW_ON_ERROR),
                'plan' => json_encode($row['plan']->toArray(), \JSON_THROW_ON_ERROR),
                'anchored' => (int) $row['anchored'], 'cast_ms' => $row['cast_ms'], 'cast_ground' => null === $row['cast_ms'] ? null : ($row['cast_ground'] ?? null),
                'fish_ready_ms' => $row['fish_ready_ms'], 'plan_end_ms' => $row['plan_end_ms'],
                'lease_until_ms' => $row['lease_until_ms'],
                'lease_renewed_ms' => $row['lease_renewed_ms'],
                'updated_at_ms' => $row['updated_at_ms'],
            ],
        );
    }

    /** A live lease excludes every protected offline voyage, even with a stale roster. Never take a second actor lock. */
    public function liveTarget(int $target, string $scene, int $now, bool $withGuests): ?Plan
    {
        $json = $this->db->fetchOne(
            'SELECT plan FROM movement_actor WHERE id = ? AND scene_id = ? AND lease_until_ms > ?'.($withGuests ? '' : ' AND guest_key IS NULL'),
            [$target, $scene, $now],
        );

        return false === $json ? null : Plan::fromArray(Json::decode((string) $json));
    }

    /** @param array<string,mixed>|null $town */
    public function walk(int $actorId, ?array $town): void
    {
        $this->db->update('movement_actor', ['town_walk' => null === $town ? null : json_encode($town, JSON_THROW_ON_ERROR)], ['id' => $actorId]);
    }

    public function hail(int $actorId, int $target, int $until): void
    {
        $this->db->update('movement_actor', ['hail_target' => $target, 'hail_until_ms' => $until], ['id' => $actorId]);
    }

    /** Deletes the row the caller holds the lock on. Only guest rows are ever deleted. */
    public function deleteGuest(int $id): void
    {
        $this->db->executeStatement('DELETE FROM movement_actor WHERE id = ? AND guest_key IS NOT NULL', [$id]);
    }

    /**
     * Ships in the scene with a live lease other than $exceptActorId, longest lease first,
     * without locks, whose plans start within $radius plus PLAN_REACH_M of $near. Guests are left
     * out while guest play is closed. A captain's name is its own (the
     * account's display name for a first captain), a guest's the label from its session.
     *
     * @return list<Candidate>
     */
    public function liveInScene(string $sceneId, int $nowMs, int $exceptActorId, Pose $near, float $radius): array
    {
        [$box, $bounds] = self::box($near, $radius);
        $rows = $this->db->fetchAllAssociative(
            'SELECT m.id, m.town_walk, m.hail_target, m.hail_until_ms, m.guest_key, m.guest_label, m.hull_id, m.refits, m.plan, COALESCE(c.name, u.display_name) AS display_name
             FROM '.self::LIVE.' LEFT JOIN user_account u ON u.id = m.user_id LEFT JOIN captain c ON c.id = m.captain_id
             WHERE m.id <> ?'.$box.'
               AND (m.guest_key IS NULL OR COALESCE((SELECT s.value FROM game_setting s WHERE s.name = ?), ?) = \'1\')
             ORDER BY m.lease_until_ms DESC LIMIT '.self::CANDIDATE_LIMIT,
            [$sceneId, $nowMs, $exceptActorId, ...$bounds, GameSettings::GUEST_PLAY, (string) (int) GameSettings::GUEST_PLAY_DEFAULT],
        );

        return array_map(static fn (array $r): array => [
            'refits' => (int) $r['refits'],
            'town' => null === $r['town_walk'] ? null : Json::decode((string) $r['town_walk']),
            'hailing' => (int) $r['hail_target'] === $exceptActorId && (int) $r['hail_until_ms'] > $nowMs,
            'actorId' => (int) $r['id'],
            'kind' => null === $r['guest_key'] ? Actor::CAPTAIN : Actor::GUEST,
            'name' => (string) (null === $r['guest_key'] ? $r['display_name'] : $r['guest_label']),
            'hullId' => (string) $r['hull_id'],
            'plan' => Plan::fromArray(Json::decode((string) $r['plan'])),
        ], $rows);
    }

    /**
     * Read other plans without locking their rows: at most CANDIDATE_LIMIT that start within
     * $radius plus PLAN_REACH_M of $near. Ships at the quay, and guests who cannot obstruct a
     * registered captain, are left out afterwards.
     *
     * @return \Generator<int, array{hullId:string,plan:Plan,until:int}>
     */
    public function contactPlans(string $sceneId, int $nowMs, int $self, bool $guest, Pose $near, float $radius): \Generator
    {
        [$box, $bounds] = self::box($near, $radius);
        $rows = $this->db->iterateAssociative(
            'SELECT m.hull_id, m.plan, m.lease_until_ms, m.town_walk IS NOT NULL AS docked, m.guest_key IS NOT NULL AS guest
             FROM '.self::LIVE.' WHERE m.id <> ?'.$box.'
             ORDER BY m.lease_until_ms DESC LIMIT '.self::CANDIDATE_LIMIT,
            [$sceneId, $nowMs, $self, ...$bounds],
        );
        foreach ($rows as $row) {
            if ($row['docked'] || (!$guest && $row['guest'])) {
                continue;
            }
            yield ['hullId' => (string) $row['hull_id'], 'plan' => Plan::fromArray(Json::decode((string) $row['plan'])), 'until' => (int) $row['lease_until_ms']];
        }
    }

    /**
     * The position is read out of the plan's JSON, which no index holds, so LIVE bounds how many
     * plans this opens. The rows it keeps are limited by the caller.
     *
     * @return array{string, list<float>} a condition on m.plan and its parameters
     */
    private static function box(Pose $near, float $radius): array
    {
        $reach = $radius + self::PLAN_REACH_M;

        return [" AND ABS(JSON_VALUE(m.plan, '$.start.x') - ?) <= ? AND ABS(JSON_VALUE(m.plan, '$.start.z') - ?) <= ?", [$near->x, $reach, $near->z, $reach]];
    }

    /** Guest ships with a live lease. Bounded by the unique guest_key index range. */
    public function liveGuestCount(int $nowMs): int
    {
        return (int) $this->db->fetchOne('SELECT COUNT(*) FROM movement_actor WHERE guest_key IS NOT NULL AND lease_until_ms > ?', [$nowMs]);
    }

    /**
     * Deletes guest rows whose lease ended at or before $leaseEndedBy (all guest rows when
     * null), at most PURGE_LIMIT per call. Ships an administrator removed are kept until
     * $removedBefore, so that guest session cannot rejoin at once. No row lock is held across
     * rows: each delete is one short statement.
     */
    public function purgeGuests(?int $leaseEndedBy, int $removedBefore): int
    {
        if (null === $leaseEndedBy) {
            return (int) $this->db->executeStatement('DELETE FROM movement_actor WHERE guest_key IS NOT NULL AND (removed_at_ms IS NULL OR removed_at_ms < ?) LIMIT '.self::PURGE_LIMIT, [$removedBefore]);
        }

        return (int) $this->db->executeStatement(
            'DELETE FROM movement_actor WHERE guest_key IS NOT NULL AND lease_until_ms <= ? AND (removed_at_ms IS NULL OR removed_at_ms < ?) LIMIT '.self::PURGE_LIMIT,
            [$leaseEndedBy, $removedBefore],
        );
    }

    /**
     * Locks a guest row by actor id for an administrator's removal and runs $fn on it.
     *
     * @template T
     *
     * @param callable(MovementRow|null): T $fn
     *
     * @return T
     */
    public function withLockedGuestById(int $actorId, callable $fn): mixed
    {
        return $this->db->transactional(function () use ($actorId, $fn) {
            $row = $this->db->fetchAssociative('SELECT * FROM movement_actor WHERE id = ? AND guest_key IS NOT NULL FOR UPDATE', [$actorId]);

            return $fn(false === $row ? null : self::row($row));
        });
    }

    /**
     * A captain's row, locked inside the caller's transaction (markets read the ship's pose while
     * they hold the captain row: captain row first, docs/movement-sync.md#storage).
     *
     * @return MovementRow|null
     */
    public function lock(int $captainId): ?array
    {
        $row = $this->db->fetchAssociative('SELECT * FROM movement_actor WHERE captain_id = ? FOR UPDATE', [$captainId]);

        return false === $row ? null : self::row($row);
    }

    /**
     * Captains' rows by captain id without locks, for the captains page.
     *
     * @param list<int> $captainIds
     *
     * @return array<int, MovementRow> by captain id
     */
    public function findCaptains(array $captainIds): array
    {
        if ([] === $captainIds) {
            return [];
        }
        $rows = $this->db->fetchAllAssociative(
            'SELECT * FROM movement_actor WHERE captain_id IN (?)',
            [$captainIds],
            [\Doctrine\DBAL\ArrayParameterType::INTEGER],
        );
        $out = [];
        foreach ($rows as $r) {
            $out[(int) $r['captain_id']] = self::row($r);
        }

        return $out;
    }

    /** @return MovementRow|null */
    private function lockActor(Actor $actor): ?array
    {
        $row = $actor->isGuest()
            ? $this->db->fetchAssociative('SELECT * FROM movement_actor WHERE guest_key = ? FOR UPDATE', [$actor->guestKey])
            : $this->db->fetchAssociative('SELECT * FROM movement_actor WHERE captain_id = ? FOR UPDATE', [$actor->captainId]);

        return false === $row ? null : self::row($row);
    }

    /**
     * @param array<string, mixed> $r
     *
     * @return MovementRow
     */
    private static function row(array $r): array
    {
        return [
            'id' => (int) $r['id'],
            'hail_until_ms' => isset($r['hail_until_ms']) ? (int) $r['hail_until_ms'] : null,
            'duel_id' => isset($r['duel_id']) ? (int) $r['duel_id'] : null,
            'encounter_ms' => isset($r['encounter_ms']) ? (int) $r['encounter_ms'] : null,
            'town_walk' => null === $r['town_walk'] ? null : Json::decode((string) $r['town_walk']),
            'user_id' => null === $r['user_id'] ? null : (int) $r['user_id'],
            'captain_id' => null === ($r['captain_id'] ?? null) ? null : (int) $r['captain_id'],
            'guest_key' => null === $r['guest_key'] ? null : (string) $r['guest_key'],
            'guest_label' => null === $r['guest_label'] ? null : (string) $r['guest_label'],
            'removed_at_ms' => null === $r['removed_at_ms'] ? null : (int) $r['removed_at_ms'],
            'scene_id' => (string) $r['scene_id'],
            'hull_id' => (string) $r['hull_id'],
            'join_id' => (string) $r['join_id'],
            'load_permille' => (int) $r['load_permille'],
            'refits' => (int) $r['refits'],
            'epoch' => (int) $r['epoch'],
            'revision' => (int) $r['revision'],
            'intent_seq' => (int) $r['intent_seq'],
            'intent' => Intent::fromArray(Json::decode((string) $r['intent'])),
            'plan' => Plan::fromArray(Json::decode((string) $r['plan'])),
            'anchored' => (bool) $r['anchored'], 'cast_ms' => null === $r['cast_ms'] ? null : (int) $r['cast_ms'], 'cast_ground' => null === $r['cast_ground'] ? null : (string) $r['cast_ground'],
            'fish_ready_ms' => null === $r['fish_ready_ms'] ? null : (int) $r['fish_ready_ms'], 'plan_end_ms' => (int) $r['plan_end_ms'],
            'lease_until_ms' => (int) $r['lease_until_ms'],
            'lease_renewed_ms' => (int) $r['lease_renewed_ms'],
            'updated_at_ms' => (int) $r['updated_at_ms'],
        ];
    }
}
