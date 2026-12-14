<?php

declare(strict_types=1);

namespace App\Movement;

/**
 * Builds a server-approved plan from a start pose and a helm intent
 * (docs/movement-sync.md#planner-server). Pure: no clock, storage or HTTP.
 */
final class Planner
{
    /** Headings closer than this need no turn. */
    private const TURN_EPSILON_RAD = 1e-4;

    public function __construct(
        private readonly Tuning $tuning,
        private readonly Voyage $voyage,
        private readonly CoastGuard $coast,
    ) {
    }

    public function plan(int $t0, Pose $start, Intent $intent, Hull $hull, float $loadFraction, Wind $wind, int $leaseUntilMs): PlannedPath
    {
        $start = $start->rounded();
        [$limitMs, $end] = $this->limit($t0, $leaseUntilMs);
        $availableMs = max(0, $limitMs - $t0);
        $massRatio = Sailing::massRatio($hull, $loadFraction);
        $inertia = Sailing::inertia($massRatio);
        $rowingTarget = $intent->rowing ? Sailing::rowingTarget($hull, $loadFraction) : 0.0;
        $targetSpeed = fn (float $h): float => max(
            $rowingTarget,
            Sailing::passageTarget($hull, $this->voyage, $loadFraction, $wind->speedMs(), $wind->sea, $intent->sails, Sailing::polarFactor($hull, Sailing::trueWindAngle($h, $wind->fromRad()))),
        );
        $leg = fn (int $ms, float $w, float $vt, float $v, float $s): Leg => Leg::rounded(
            $ms,
            $w,
            $vt,
            Sailing::responseTimeSec($hull, $this->voyage, $inertia, $intent->sails, round($vt, 6) < $v),
            $s,
        );

        $legs = [];
        $usedMs = 0;
        $p = $start;
        $delta = Sailing::angleDelta($start->h, Sailing::wrap(deg2rad($intent->headingDeg)));
        if (abs($delta) > self::TURN_EPSILON_RAD) {
            $authority = Sailing::clamp(0.04 + $start->v / (0.49 * $hull->maxSpeedMs), $this->tuning->minHelmAuthority, 1.0);
            // Back opposite sweeps while stopped by the shore, before ordering forward strokes.
            if ('furled' === $intent->sails && !$intent->rowing && $start->v < 0.8 && $this->coast->clearance($start->x, $start->z, 95) < 95) {
                $authority = max(0.82, $authority);
            }
            $rate = Sailing::cruisingYawRate($hull, $loadFraction) * $authority;
            $chunks = max(1, (int) ceil(abs($delta) / deg2rad($this->tuning->turnChunkDeg) - 1e-9));
            $chunk = $delta / $chunks;
            $chunkMs = max(1, (int) ceil(abs($chunk) / $rate * 1000));
            // Track the unwrapped heading so each chunk aims at its exact end heading and
            // rounding w to 1e-6 does not accumulate over the turn.
            $heading = $start->h;
            for ($k = 1; $k <= $chunks && $usedMs < $availableMs; ++$k) {
                $w = round(($start->h + $chunk * $k - $heading) / ($chunkMs / 1000), 6);
                $ms = min($chunkMs, $availableMs - $usedMs);
                $next = $leg($ms, $w, $targetSpeed($p->h + $w * $chunkMs / 2000), $p->v, $this->voyage->hardTurnScale);
                $legs[] = $next;
                $p = Trajectory::advance($p, $next, $ms / 1000);
                $heading += $w * $ms / 1000;
                $usedMs += $ms;
            }
        }
        if ($usedMs < $availableMs) {
            $legs[] = $leg($availableMs - $usedMs, 0.0, $targetSpeed($p->h), $p->v, $this->voyage->groundScale);
        }

        return $this->clipAtCoast(new PlannedPath($t0, $start, $legs, $t0 + Trajectory::durationMs($legs), $end), $hull);
    }

    /**
     * A plan keeps the wind it started with for at most segmentMaxMs; the next plan reads the
     * new wind. Weather steps do not cut plans, so ships never stop at one.
     *
     * @return array{int, string}
     */
    private function limit(int $t0, int $leaseUntilMs): array
    {
        $open = $t0 + $this->tuning->segmentMaxMs;

        return $leaseUntilMs <= $open ? [$leaseUntilMs, PlannedPath::LEASE] : [$open, PlannedPath::OPEN];
    }

    /** Cuts the plan back to the last sample before it enters a coastline ring or the edge margin. */
    private function clipAtCoast(PlannedPath $path, Hull $hull): PlannedPath
    {
        if ($this->farFromEverything($path, $hull)) {
            return $path;
        }
        $topWorldSpeed = max($hull->maxSpeedMs, $path->start->v) * max($this->voyage->groundScale, $this->voyage->hardTurnScale);
        $stepMs = max(1, min($this->tuning->coastSampleMs, (int) floor($this->tuning->coastSampleMaxM / max(1e-9, $topWorldSpeed) * 1000)));
        // Older saved poses may already be inside the margin. Allow turning in
        // place and outward travel. Never let a sample take the hull closer.
        $room = $this->coast->clearance($path->start->x, $path->start->z, $hull->shoreClearanceM);
        $previous = $path->t0;
        $t = $path->t0;
        while ($t < $path->endMs) {
            $t = min($t + $stepMs, $path->endMs);
            $p = $path->evaluate($t);
            $hit = $this->coast->check($p->x, $p->z);
            $nextRoom = $this->coast->clearance($p->x, $p->z, $hull->shoreClearanceM);
            if ($nextRoom + 1e-6 < $room) {
                $hit ??= CoastGuard::COAST;
            }
            $room = max($room, $nextRoom);
            if (null !== $hit) {
                return self::truncate($path, $previous - $path->t0, $hit);
            }
            $previous = $t;
        }

        return $path;
    }

    /**
     * True when no sample of the plan can reach the coast or the edge margin: the start is open
     * water farther from every shoreline than the plan can travel plus the hull clearance, and
     * as far inside the edge margin. Every sample then passes clipAtCoast()'s checks, so skipping
     * them gives the same plan for a fraction of the work. Open-sea voyages rely on it.
     */
    private function farFromEverything(PlannedPath $path, Hull $hull): bool
    {
        $reach = 0.0;
        $p = $path->start;
        foreach ($path->legs as $leg) {
            $reach += $leg->s * max($p->v, $leg->vt) * $leg->ms / 1000;
            $p = Trajectory::advance($p, $leg, $leg->ms / 1000);
        }
        $radius = $reach + $hull->shoreClearanceM + 1.0;
        $x = $path->start->x;
        $z = $path->start->z;

        return null === $this->coast->check($x, $z)
            && $this->coast->edgeRoom($x, $z) > $reach + 1.0
            && $this->coast->clearance($x, $z, $radius) >= $radius;
    }

    private static function truncate(PlannedPath $path, int $keepMs, string $end): PlannedPath
    {
        $legs = [];
        foreach ($path->legs as $leg) {
            if ($keepMs <= 0) {
                break;
            }
            $legs[] = $leg->ms <= $keepMs ? $leg : $leg->withMs($keepMs);
            $keepMs -= $leg->ms;
        }

        return new PlannedPath($path->t0, $path->start, $legs, $path->t0 + Trajectory::durationMs($legs), $end);
    }
}
