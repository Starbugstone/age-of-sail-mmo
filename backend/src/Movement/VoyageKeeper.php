<?php

declare(strict_types=1);

namespace App\Movement;

use Psr\Cache\CacheItemPoolInterface;

/**
 * Bookkeeping shared by the owner's movement calls and the observers' roster
 * (docs/movement-sync.md#offline-voyages): checkpoints, plan revisions, away visibility, the
 * route box the roster index reads and the `voyage` answer. Pure apart from the app cache that
 * memoises observers' evaluations.
 *
 * @phpstan-import-type VoyageRow from VoyageStore
 * @phpstan-import-type MovementRow from MovementStore
 * @phpstan-import-type Waypoint from VoyageCourse
 *
 * @phpstan-type VoyageAnswer array{offlineRefusal?:string,status: string, waypoints: list<Waypoint>, currentIndex: int, remainingSeconds: int|null, progress: float, distanceSailedM: float, arrivedAtMs?: int, rev: int}
 */
final class VoyageKeeper
{
    /** The stored visibility runs this much past what is needed, so a ship moving online rewrites it rarely. */
    private const VISIBLE_SLACK_MS = 3_600_000;
    /** Margin of the stored route box, world metres: turns and the arrival radius stay inside it. */
    private const BOX_PAD_M = 2000;
    /** Cached observer checkpoints expire after this long without use. */
    private const CACHE_TTL_S = 3600;

    public function __construct(
        private readonly MovementData $data,
        private readonly VoyageEvaluator $evaluator,
        private readonly CacheItemPoolInterface $cache,
    ) {
    }

    public function evaluator(): VoyageEvaluator
    {
        return $this->evaluator;
    }

    /**
     * Guests never get a voyage or away visibility: only an account's movement row qualifies
     * (guest rows carry a guest_key and no user_id, docs/movement-sync.md#guests).
     *
     * @param MovementRow $actor
     */
    public static function eligible(array $actor): bool
    {
        return null !== $actor['user_id'] && null === $actor['guest_key'];
    }

    /** @return VoyageRow */
    public function blank(int $actorId, string $sceneId, string $hullId, int $now): array
    {
        return [
            'actor_id' => $actorId, 'scene_id' => $sceneId, 'rev' => 0, 'status' => VoyageStore::IDLE, 'waypoints' => [], 'sails' => 'full',
            'hull_id' => $hullId, 'load_permille' => 0, 'refits' => 0, 't0_ms' => 0, 'start_pose' => null, 'checkpoint' => null, 'arrived_at_ms' => null,
            'plan_epoch' => 0, 'rev_base' => 0, 'rev_step' => 0, 'away_sailed_m' => 0.0, 'command_id' => '', 'command_hash' => '',
            'command_answer' => null, 'visible_until_ms' => 0, 'min_x' => 0, 'max_x' => 0, 'min_z' => 0, 'max_z' => 0, 'updated_at_ms' => $now,
        ];
    }

    /**
     * Revision of the plan derived from checkpoint $cp. Within one epoch it grows by one per
     * step from rev_base, so observers' (epoch, rev) ordering accepts each new step; an ended
     * voyage keeps the revision of the step after its end.
     *
     * @param VoyageRow $row
     */
    public static function planRev(array $row, VoyageCheckpoint $cp): int
    {
        $step = $cp->sailing() ? $cp->step : ($cp->endStep ?? $cp->step) + 1;

        return $row['rev_base'] + max(0, $step - $row['rev_step']);
    }

    /**
     * Step of the plan the actor row holds, when that plan was derived from this voyage.
     *
     * @param VoyageRow   $row
     * @param MovementRow $actor
     */
    public static function storedPlanStep(array $row, array $actor): int
    {
        return $row['rev_step'] + max(0, $actor['revision'] - $row['rev_base']);
    }

    /**
     * The furthest known checkpoint at or before $t: the stored one, or a later one an observer
     * cached.
     */
    public function bestCheckpoint(VoyageCourse $course, VoyageCheckpoint $stored, int $t): VoyageCheckpoint
    {
        $item = $this->cache->getItem($this->cacheKey($course));
        $cached = $item->isHit() ? $item->get() : null;
        if (\is_array($cached)) {
            try {
                $cp = VoyageCheckpoint::fromArray($cached);
            } catch (\UnexpectedValueException) {
                return $stored;
            }
            if ($cp->step > $stored->step && $cp->t <= $t) {
                return $cp;
            }
        }

        return $stored;
    }

    public function remember(VoyageCourse $course, VoyageCheckpoint $cp): void
    {
        $item = $this->cache->getItem($this->cacheKey($course));
        $cached = $item->isHit() ? $item->get() : null;
        if (\is_array($cached) && \is_int($cached['step'] ?? null) && $cached['step'] >= $cp->step) {
            return;
        }
        $this->cache->save($item->set($cp->toArray())->expiresAfter(self::CACHE_TTL_S));
    }

    /**
     * The row with its away visibility and route box brought up to date for $actor, or null
     * when the stored values already cover it (no write needed).
     *
     * @param VoyageRow|null $row
     * @param MovementRow    $actor
     *
     * @return VoyageRow|null
     */
    public function touched(?array $row, array $actor, int $now): ?array
    {
        $base = $row ?? $this->blank($actor['id'], $actor['scene_id'], $actor['hull_id'], $now);
        [$visible, $box] = $this->extent($base, $actor);
        if (null !== $row && $row['scene_id'] === $actor['scene_id'] && $row['visible_until_ms'] >= $visible
            && $row['min_x'] <= $box[0] && $row['max_x'] >= $box[1] && $row['min_z'] <= $box[2] && $row['max_z'] >= $box[3]) {
            return null;
        }

        return $this->withExtent($base, $actor, $now);
    }

    /**
     * @param VoyageRow   $row
     * @param MovementRow $actor
     *
     * @return VoyageRow
     */
    public function withExtent(array $row, array $actor, int $now): array
    {
        [$visible, $box] = $this->extent($row, $actor);

        return [
            ...$row,
            'scene_id' => $actor['scene_id'],
            'visible_until_ms' => $visible + self::VISIBLE_SLACK_MS,
            'min_x' => (int) floor($box[0] - self::BOX_PAD_M),
            'max_x' => (int) ceil($box[1] + self::BOX_PAD_M),
            'min_z' => (int) floor($box[2] - self::BOX_PAD_M),
            'max_z' => (int) ceil($box[3] + self::BOX_PAD_M),
            'updated_at_ms' => $now,
        ];
    }

    /**
     * When an away ship stops being visible: idle or ended ships awayVisibleMs after their
     * captain left (or after arrival, whichever is later); a sailing ship at least until its
     * voyage can no longer run.
     *
     * @param VoyageRow $row
     */
    public function visibleUntil(array $row, int $leaseUntilMs, ?int $endedAtMs = null): int
    {
        $tuning = $this->data->tuning();
        if (VoyageStore::SAILING === $row['status'] && null === $endedAtMs) {
            // No expiry while under way. An observer can narrow this once it sees the voyage end.
            return \PHP_INT_MAX - self::VISIBLE_SLACK_MS;
        }

        return max($leaseUntilMs, $endedAtMs ?? $row['arrived_at_ms'] ?? 0) + $tuning->awayVisibleMs;
    }

    /**
     * The voyage as join and sync report it. remainingSeconds is an estimate: each remaining leg
     * at the hull's passage speed in the current step's wind, so it refines as the wind changes.
     *
     * @param VoyageRow $row
     *
     * @return VoyageAnswer
     */
    public function answer(array $row, ?VoyageState $state, Plan $plan): array
    {
        $course = VoyageStore::course($row);
        $status = null === $state ? $row['status'] : $state->status;
        $index = null === $state ? ($row['checkpoint']->index ?? 0) : $state->index;
        $remaining = null === $course || null === $state ? 0.0 : VoyageCourse::pathLength($state->pose->x, $state->pose->z, $course->waypoints, $index);
        $total = $course?->lengthM() ?? 0.0;
        $seconds = match (true) {
            VoyageCheckpoint::ARRIVED === $status => 0,
            null !== $state && $state->sailing() && Plan::ARRIVED === $plan->end => (int) ceil(($plan->endMs - $state->t) / 1000),
            null !== $state && $state->sailing() && null !== $state->remainingSeconds => (int) ceil($state->remainingSeconds),
            default => null,
        };
        $answer = [
            'status' => $status,
            'waypoints' => $row['waypoints'],
            'currentIndex' => $index,
            'remainingSeconds' => $seconds,
            'progress' => VoyageCheckpoint::ARRIVED === $status || $total <= 0 ? 1.0 : round(max(0.0, min(1.0, 1 - $remaining / $total)), 4),
            'distanceSailedM' => round($row['away_sailed_m'], 1),
            'rev' => $row['rev'],
        ];
        if (isset($row['offline_refusal']) && VoyageCheckpoint::ARRIVED !== $status) {
            $answer['offlineRefusal'] = $row['offline_refusal'];
        }
        $ended = null === $state ? $row['arrived_at_ms'] : ($state->endedAtMs ?? $row['arrived_at_ms']);
        if (null !== $ended && VoyageCheckpoint::SAILING !== $status) {
            $answer['arrivedAtMs'] = $ended;
        }

        return $answer;
    }

    /**
     * Visibility deadline (before slack) and the box [minX, maxX, minZ, maxZ] the ship can
     * still occupy.
     *
     * @param VoyageRow   $row
     * @param MovementRow $actor
     *
     * @return array{int, array{float, float, float, float}}
     */
    private function extent(array $row, array $actor): array
    {
        $cp = $row['checkpoint'];
        if (VoyageStore::SAILING === $row['status'] && null !== $cp) {
            $xs = [$cp->pose->x];
            $zs = [$cp->pose->z];
            foreach (\array_slice($row['waypoints'], $cp->index) as $wp) {
                $xs[] = $wp['x'];
                $zs[] = $wp['z'];
            }

            return [$this->visibleUntil($row, $actor['lease_until_ms']), [min($xs), max($xs), min($zs), max($zs)]];
        }
        if (\in_array($row['status'], [VoyageStore::ARRIVED, VoyageStore::STOPPED], true) && null !== $cp) {
            $p = $cp->pose;
        } else {
            $p = $actor['plan']->evaluate(min($actor['plan_end_ms'], $actor['lease_until_ms']));
        }

        return [$this->visibleUntil($row, $actor['lease_until_ms']), [$p->x, $p->x, $p->z, $p->z]];
    }

    private function cacheKey(VoyageCourse $course): string
    {
        return 'voyage.'.$course->actorId.'.'.$course->key();
    }
}
