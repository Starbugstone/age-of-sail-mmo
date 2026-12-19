<?php

declare(strict_types=1);

namespace App\Movement;

use App\Weather\WeatherHistory;

/**
 * Deterministic voyage evaluation (docs/movement-sync.md#offline-voyages). A voyage is a sequence
 * of voyageStepMs steps aligned to its start time. Each step consists of Planner::plan() calls from the
 * current pose at each waypoint or change of propulsion. The resulting legs are
 * the same Legs that Trajectory evaluates and a plan carries. Online plans, offline gaps and
 * observers all read the same legs, so a reconnect never moves the ship.
 *
 * Step k reads the wind at its start pose at t0 + k·step − step, a past instant (the lag rule),
 * and RegionalWeather's answer for a past instant never changes. The same t therefore always
 * gives the same pose, from any checkpoint. No clock, storage or HTTP here.
 *
 * @phpstan-import-type Waypoint from VoyageCourse
 */
final class VoyageEvaluator
{
    /** Step results kept per instance, so a plan and a state of the same request share work. */
    private const MEMO_SIZE = 64;

    /** @var array<string, VoyageStep> */
    private array $memo = [];

    private ?Planner $planner = null;

    private ?WeatherHistory $reads = null;
    private readonly VoyagePilot $pilot;

    public function __construct(
        private readonly MovementData $data,
        private readonly MovementWind $wind,
    ) {
        $this->pilot = new VoyagePilot($data);
    }

    /**
     * Shares weather reads between the steps of this request. Every sample is at or before
     * $nowMs (the lag rule), so one list of publications up to $nowMs answers them all.
     */
    public function horizon(int $nowMs): void
    {
        $this->reads = $this->wind->history($nowMs);
    }

    /** Evaluates step $from->step. A voyage that has ended carries its final state forward. */
    public function step(VoyageCourse $course, VoyageCheckpoint $from): VoyageStep
    {
        $key = $course->key().':'.$from->step.':'.hash('xxh64', json_encode($from->toArray(), \JSON_THROW_ON_ERROR));
        if (isset($this->memo[$key])) {
            return $this->memo[$key];
        }
        if (\count($this->memo) >= self::MEMO_SIZE) {
            array_shift($this->memo);
        }

        return $this->memo[$key] = $this->compute($course, $from);
    }

    /** Checkpoint at the start of step $k, running at most $maxSteps steps from $from. */
    public function advance(VoyageCourse $course, VoyageCheckpoint $from, int $k, int $maxSteps): VoyageCheckpoint
    {
        $stepMs = $this->data->tuning()->voyageStepMs;
        $cp = $from;
        for ($n = 0; $cp->step < $k; ++$n) {
            if (!$cp->sailing()) {
                return $cp->carriedTo($k, $course->t0 + $k * $stepMs);
            }
            if ($n >= $maxSteps) {
                break;
            }
            $cp = $this->step($course, $cp)->next;
        }

        return $cp;
    }

    /**
     * The voyage at time $t, resumed from $from (any checkpoint at or before $t). With $maxSteps
     * reached first, the state is that of the furthest checkpoint and `complete` is false.
     */
    public function at(VoyageCourse $course, VoyageCheckpoint $from, int $t, ?int $maxSteps = null): VoyageState
    {
        $tuning = $this->data->tuning();
        $t = max($t, $course->t0);
        $k = intdiv($t - $course->t0, $tuning->voyageStepMs);
        $cp = $this->advance($course, $from, $k, $maxSteps ?? $tuning->voyageMaxStepsPerEval);
        $complete = $cp->step >= $k;
        if (!$complete) {
            $t = $cp->t;
        }
        if (!$cp->sailing()) {
            return new VoyageState($cp, $t, $cp->pose, $cp->index, $cp->status, $cp->endedAtMs, $cp->sailedM, null, $complete);
        }
        $step = $this->step($course, $cp);
        $index = $cp->index;
        foreach ($step->passes as $pass) {
            if ($pass['atMs'] <= $t) {
                $index = $pass['index'];
            }
        }
        $next = $step->next;
        if (!$next->sailing() && null !== $next->endedAtMs && $next->endedAtMs <= $t) {
            // Ended inside this step: the ended state, carried back to the step start, is the
            // checkpoint to keep; its time does not matter once nothing moves.
            return new VoyageState($next->carriedTo($cp->step, $cp->t), $t, $next->pose, $next->index, $next->status, $next->endedAtMs, $next->sailedM, null, $complete);
        }
        $pose = Trajectory::evaluate($cp->t, $cp->pose, $step->legs, $t);
        $hull = $this->data->hull($course->hullId, $course->refits) ?? throw MovementException::of('hull_unknown');

        return new VoyageState(
            $cp,
            $t,
            $pose,
            $index,
            VoyageCheckpoint::SAILING,
            null,
            $cp->sailedM + self::distance($cp->pose, $step->legs, $t - $cp->t),
            null === $step->wind ? null : $this->passageSeconds($hull, $course->loadPermille / 1000, $step->wind, $course->sails, $pose->x, $pose->z, $course->waypoints, $index),
            $complete,
        );
    }

    /**
     * Seconds to sail from (x, z) through waypoints $index onwards, each leg at the hull's
     * passage speed on its bearing in $wind (Sailing::passageTarget, the speed the planner
     * settles at). Tacking includes an estimate for time to turn. Acceleration and turns at
     * waypoints are left out. Only the local approach needs a shore lookup.
     *
     * @param list<Waypoint> $waypoints
     */
    public function passageSeconds(Hull $hull, float $loadFraction, Wind $wind, string $sails, float $x, float $z, array $waypoints, int $index): ?float
    {
        $voyage = $this->data->voyage();
        $tuning = $this->data->tuning();
        $arriveM = $tuning->waypointArriveM;
        $seconds = 0.0;
        for ($i = $index, $n = \count($waypoints); $i < $n; ++$i) {
            $wp = $waypoints[$i];
            $length = hypot($wp['x'] - $x, $wp['z'] - $z);
            $bearing = atan2($wp['x'] - $x, $wp['z'] - $z);
            $speed = $this->pilot->passage($hull, $loadFraction, $wind, $sails, $bearing, $length)['speed'] * $voyage->groundScale;
            // Only inspect local water. An estimate must not scan the coast at every future waypoint.
            $close = $i === $index && $this->data->coastGuard()->inChannel($x, $z, $wp['x'], $wp['z'], $tuning);
            $channelM = $close ? min($length, $tuning->channelLookAheadM) : 0.0;
            $rowing = Sailing::rowingTarget($hull, $loadFraction) * $voyage->groundScale;
            if ($length > $arriveM && $speed < 0.05) {
                return null;
            }
            $seconds += $channelM / max($rowing, 0.05) + ($length - $channelM) / max($speed, 0.05);
            if ($i === $n - 1) {
                // Replace the last stretch at passage speed with its estimated coast.
                // Once the published plan includes arrival, the owner gets its exact time.
                $v = ($channelM === $length ? $rowing : $speed) / $voyage->groundScale;
                $inertia = Sailing::inertia(Sailing::massRatio($hull, $loadFraction));
                $tau = Sailing::responseTimeSec($hull, $voyage, $inertia, 'furled', true);
                if ($v > $tuning->stopSpeedMs) {
                    $seconds += $tau * (log($v / $tuning->stopSpeedMs) - 1 + $tuning->stopSpeedMs / $v);
                }
            }
            $x = $wp['x'];
            $z = $wp['z'];
        }

        return $seconds;
    }

    /**
     * The plan of step $at->step: the legs of that step and the next, from the step's own start
     * pose and time. Both steps read winds at or before $at->t, so the plan never uses a future
     * sample. An ended voyage holds its final pose from the end time on.
     */
    public function plan(VoyageCourse $course, VoyageCheckpoint $at, int $epoch, int $rev, int $intentSeq): Plan
    {
        if (!$at->sailing()) {
            $endedAt = $at->endedAtMs ?? $at->t;
            $wind = $this->wind->at($course->sceneId, $at->pose->x, $at->pose->z, $endedAt - $this->data->tuning()->voyageStepMs, $this->reads);
            $rest = new Pose($at->pose->x, $at->pose->z, $at->pose->h, 0.0);

            return new Plan($course->actorId, $course->sceneId, $epoch, $rev, $endedAt, $rest, [], $endedAt, self::endReason($at), $wind->toArray(), Intent::hold($rest->h)->withSeq($intentSeq));
        }
        $first = $this->step($course, $at);
        $second = $this->step($course, $first->next);
        $legs = [...$first->legs, ...$second->legs];
        $ended = !$first->next->sailing() ? $first->next : $second->next;
        $wind = $first->wind ?? $this->wind->at($course->sceneId, $at->pose->x, $at->pose->z, $at->t - $this->data->tuning()->voyageStepMs, $this->reads);
        $heading = $first->headingDeg ?? round(rad2deg(Sailing::wrap($at->pose->h)), 4);

        return new Plan(
            $course->actorId,
            $course->sceneId,
            $epoch,
            $rev,
            $at->t,
            $at->pose,
            $legs,
            $at->t + Trajectory::durationMs($legs),
            $ended->sailing() ? PlannedPath::OPEN : self::endReason($ended),
            $wind->toArray(),
            new Intent($intentSeq, $heading, $first->rowing ? 'furled' : ($first->legs[0]->drive ?? 'furled'), $first->rowing),
        );
    }

    /** Plan `end` for an ended voyage. Old expired checkpoints still map to 'open'. */
    private static function endReason(VoyageCheckpoint $cp): string
    {
        return match ($cp->end) {
            'arrived' => Plan::ARRIVED,
            CoastGuard::COAST => CoastGuard::COAST,
            CoastGuard::EDGE => CoastGuard::EDGE,
            default => PlannedPath::OPEN,
        };
    }

    private function compute(VoyageCourse $course, VoyageCheckpoint $from): VoyageStep
    {
        $tuning = $this->data->tuning();
        $stepMs = $tuning->voyageStepMs;
        $nextT = $from->t + $stepMs;
        if (!$from->sailing()) {
            return new VoyageStep($from, [], $from->carriedTo($from->step + 1, $nextT), null, null, []);
        }
        $hull = $this->data->hull($course->hullId, $course->refits) ?? throw MovementException::of('hull_unknown');
        $load = $course->loadPermille / 1000;
        // The lag rule: every stretch of step k reads the wind of t0 + k·step − step.
        $windAtMs = $from->t - $stepMs;
        $count = \count($course->waypoints);
        $planner = $this->planner ??= $this->data->planner();

        $p = $from->pose;
        $t = $from->t;
        $index = $from->index;
        $sailed = $from->sailedM;
        $approach = new VoyageApproach($tuning, $this->data->voyage(), $hull, $load);
        $departureEnd = $course->t0 + ($course->start->v <= $tuning->stopSpeedMs ? (int) round(1000 * $tuning->sailChangeSec) : 0);
        $legs = [];
        $passes = [];
        $wind = null;
        $heading = null;
        $firstRowing = null;
        $end = null;
        $windIndex = null;
        $w = null;
        // Allow one departure and a bounded number of approach corrections in addition to the marks.
        $corrections = 0;
        while (null === $end && $t < $nextT) {
            $wp = $course->waypoints[$index];
            $close = $this->data->coastGuard()->inChannel($p->x, $p->z, $wp['x'], $wp['z'], $tuning);
            $arriveM = $close ? $tuning->channelArriveM : $tuning->waypointArriveM;
            $final = $index === $count - 1;
            $distance = hypot($wp['x'] - $p->x, $wp['z'] - $p->z);
            if (!$final && $distance <= $arriveM) {
                $passes[] = ['atMs' => $t, 'index' => ++$index];
                continue;
            }
            if ($final && $distance <= $tuning->stopRadiusM && $p->v <= $tuning->stopSpeedMs) {
                ++$index;
                $end = [VoyageCheckpoint::ARRIVED, 'arrived'];
                break;
            }
            if (null === $w || $windIndex !== $index) {
                $w = $this->wind->at($course->sceneId, $p->x, $p->z, $windAtMs, $this->reads);
                $windIndex = $index;
            }
            // Look around a nearby bend before setting sail. A ship that gathers
            // way just before a narrow channel can no longer turn inside it.
            $following = $course->waypoints[$index + 1] ?? null;
            $channelAhead = !$close && null !== $following && $distance <= $tuning->channelLookAheadM
                && $this->data->coastGuard()->inChannel($wp['x'], $wp['z'], $following['x'], $following['z'], $tuning);
            $intent = $this->pilot->order($course, $index, $p, $hull, $w, $close || $channelAhead);
            $starting = $t < $departureEnd && 'full' === $intent->sails;
            $intent = $approach->trim($intent, $p, $final ? $distance : INF, $starting, $close);
            $until = $starting ? min($nextT, $departureEnd) : $nextT;
            $bearing = atan2($wp['x'] - $p->x, $wp['z'] - $p->z);
            // Judge every trial only up to the next mark or rig change. Even
            // an open turn must leave enough room for the ship to lose way.
            $alternatives = null;
            $braking = false;
            while (true) {
                $coastingAlongBank = $final && $close && 'furled' === $intent->sails && !$intent->rowing;
                $path = $planner->plan($t, $p, $intent, $hull, $load, $w, $until, $coastingAlongBank);
                $hitMs = $final ? null : $this->closestApproach($p, $path->legs, $wp, $arriveM, $hull);
                $keepMs = $hitMs;
                $directTurn = 0.0 !== ($path->legs[0]->w ?? 0.0) && abs(Sailing::angleDelta($bearing, deg2rad($intent->headingDeg))) < 1e-4;
                if (null === $hitMs && $corrections < 32 && ($final || $directTurn)) {
                    $keepMs = $approach->changeMs($p, $path->legs, $intent, $distance, $final);
                }
                $run = null === $keepMs || $t + $keepMs >= $path->endMs ? $path->legs : self::truncate($path->legs, $keepMs);
                // Trajectory::evaluate reports rest when a network plan ends.
                // A voyage carries its physical speed into the following step.
                $after = self::fold($p, $run);
                if ($braking) {
                    break;
                }
                $clipped = CoastGuard::COAST === $path->end || CoastGuard::EDGE === $path->end;
                $cutShort = null !== $keepMs && $t + $keepMs < $path->endMs;
                if ((!$clipped || $cutShort) && $planner->canStop($after, $hull, $approach->coastSec, $intent->rowing || $coastingAlongBank)) {
                    break;
                }
                // Once the last mark is inside the run-out, another powered
                // trial would have passed its own braking point before it starts.
                $alternatives ??= $this->pilot->corrections($intent, $course, $index, $p,
                    !$final || !$approach->brakingDistanceReached($p, $distance));
                // With no safe powered turn, furl and coast to the last safe sample.
                $braking = [] === $alternatives;
                $intent = array_shift($alternatives) ?? Intent::hold($p->h);
            }
            if (null === $hitMs && null !== $keepMs) {
                ++$corrections;
            }
            $wind ??= $w;
            $heading ??= $intent->headingDeg;
            $firstRowing ??= $intent->rowing;
            if ([] !== $run) {
                $run[0] = $run[0]->withDrive($intent->rowing ? 'oars' : $intent->sails);
            }
            $runMs = Trajectory::durationMs($run);
            $sailed += self::distance($p, $run, $runMs);
            // A ship that just shed way in open water gets a fresh turn
            // from rest. Stop retrying if it was already at rest and blocked.
            $blockedAtRest = $braking && $p->v <= $tuning->stopSpeedMs;
            $p = $after;
            $t += $runMs;
            $legs = [...$legs, ...$run];
            if (null !== $hitMs) {
                $passes[] = ['atMs' => $t, 'index' => ++$index];
            } elseif (0 === $runMs || $blockedAtRest || ($t === $path->endMs && \in_array($path->end, [CoastGuard::COAST, CoastGuard::EDGE], true))) {
                $end = [VoyageCheckpoint::STOPPED, CoastGuard::EDGE === $path->end ? CoastGuard::EDGE : CoastGuard::COAST];
            }
        }
        if (null === $end) {
            $next = new VoyageCheckpoint($from->step + 1, $nextT, $p, $index, VoyageCheckpoint::SAILING, $sailed);
        } else {
            // Only residual drift remains at arrival. A coast or edge is still a hard stop.
            $rest = new Pose($p->x, $p->z, $p->h, 0.0);
            $next = new VoyageCheckpoint($from->step + 1, $nextT, $rest, $index, $end[0], $sailed, $t, $end[1], $from->step);
        }

        return new VoyageStep($from, $legs, $next, $wind, $heading, $passes, $firstRowing ?? false);
    }

    /** A local pilot may lose its render loop. Limit its existing coast-checked path
     * to closest approach, without granting an offline voyage.
     *
     * @param Waypoint $stop
     */
    public function stopAt(PlannedPath $path, array $stop, Hull $hull): PlannedPath
    {
        $tuning = $this->data->tuning();
        $radius = $this->data->coastGuard()->inChannel($path->start->x, $path->start->z, $stop['x'], $stop['z'], $tuning)
            ? $tuning->channelArriveM : $tuning->waypointArriveM;
        if (0.0 === $path->start->v && hypot($stop['x'] - $path->start->x, $stop['z'] - $path->start->z) <= $radius) {
            return new PlannedPath($path->t0, $path->start, [], $path->t0, Plan::ARRIVED);
        }
        $hit = $this->closestApproach($path->start, $path->legs, $stop, $radius, $hull);
        if (null === $hit) {
            return $path;
        }

        return new PlannedPath($path->t0, $path->start, self::truncate($path->legs, $hit), $path->t0 + $hit, Plan::ARRIVED);
    }

    /**
     * Milliseconds into $legs of the closest approach to $wp, when it comes within $arriveM;
     * null when the legs never do. Samples at most half the arrival radius apart at the hull's
     * top world speed, then narrows the bracket around the nearest sample to 1 ms.
     *
     * @param list<Leg>                 $legs
     * @param array{x: float, z: float} $wp
     */
    private function closestApproach(Pose $p, array $legs, array $wp, float $arriveM, Hull $hull): ?int
    {
        $total = Trajectory::durationMs($legs);
        // Every pose of the legs lies within their travelled distance of the start.
        if (0 === $total || hypot($wp['x'] - $p->x, $wp['z'] - $p->z) - self::distance($p, $legs, $total) > $arriveM) {
            return null;
        }
        $voyage = $this->data->voyage();
        $top = max($hull->maxSpeedMs, $p->v) * max($voyage->groundScale, $voyage->hardTurnScale);
        $dt = max(1, min(1000, (int) floor($arriveM / 2 / max(1e-9, $top) * 1000)));
        $d = static function (int $ms) use ($p, $legs, $wp): float {
            $q = Trajectory::evaluate(0, $p, $legs, $ms);

            return hypot($q->x - $wp['x'], $q->z - $wp['z']);
        };
        $samples = [];
        for ($ms = $dt;; $ms = min($ms + $dt, $total)) {
            $samples[] = $ms;
            if ($ms >= $total) {
                break;
            }
        }
        $inside = null;
        foreach ($samples as $i => $ms) {
            if ($d($ms) <= $arriveM) {
                $inside = $i;
                break;
            }
        }
        if (null === $inside) {
            return null;
        }
        $j = $inside;
        while (isset($samples[$j + 1]) && $d($samples[$j + 1]) < $d($samples[$j])) {
            ++$j;
        }
        $lo = $j > 0 ? $samples[$j - 1] : 0;
        $hi = $samples[$j + 1] ?? $total;
        while ($hi - $lo > 2) {
            $m1 = $lo + intdiv($hi - $lo, 3);
            $m2 = $hi - intdiv($hi - $lo, 3);
            if ($d($m1) <= $d($m2)) {
                $hi = $m2;
            } else {
                $lo = $m1;
            }
        }
        $best = $lo;
        for ($ms = $lo + 1; $ms <= $hi; ++$ms) {
            if ($d($ms) < $d($best)) {
                $best = $ms;
            }
        }

        return max(1, $best);
    }

    /**
     * Pose after every leg, keeping the water speed (Trajectory::evaluate stops the ship at a
     * plan's end; a voyage step hands its speed to the next step).
     *
     * @param list<Leg> $legs
     */
    private static function fold(Pose $p, array $legs): Pose
    {
        foreach ($legs as $leg) {
            $p = Trajectory::advance($p, $leg, $leg->ms / 1000);
        }

        return $p;
    }

    /**
     * World metres travelled over the first $ms of $legs: s·∫v dt, closed form per leg.
     *
     * @param list<Leg> $legs
     */
    private static function distance(Pose $p, array $legs, int $ms): float
    {
        $total = 0.0;
        foreach ($legs as $leg) {
            if ($ms <= 0) {
                break;
            }
            $part = min($ms, $leg->ms);
            $t = $part / 1000;
            $total += $leg->s * ($leg->vt * $t + ($p->v - $leg->vt) * $leg->tau * (1 - exp(-$t / $leg->tau)));
            $p = Trajectory::advance($p, $leg, $t);
            $ms -= $part;
        }

        return $total;
    }

    /**
     * @param list<Leg> $legs
     *
     * @return list<Leg>
     */
    private static function truncate(array $legs, int $keepMs): array
    {
        $out = [];
        foreach ($legs as $leg) {
            if ($keepMs <= 0) {
                break;
            }
            $out[] = $leg->ms <= $keepMs ? $leg : $leg->withMs($keepMs);
            $keepMs -= $leg->ms;
        }

        return $out;
    }
}
