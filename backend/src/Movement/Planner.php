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

    public function plan(int $t0, Pose $start, Intent $intent, Hull $hull, float $loadFraction, Wind $wind, int $leaseUntilMs, bool $coastingAlongBank = false): PlannedPath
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
            $steerageSpeed = 0.49 * $hull->maxSpeedMs;
            $authority = Sailing::clamp(0.04 + $start->v / $steerageSpeed, $this->tuning->minHelmAuthority, 1.0);
            // Work opposed sweeps before pulling forward on a large turn. Otherwise
            // a ship facing the quay runs into the bank before it can bear away.
            $pivot = 'furled' === $intent->sails && $start->v < 0.8
                && (!$intent->rowing || abs($delta) > deg2rad($this->tuning->channelTurnDeg))
                && $this->coast->clearance($start->x, $start->z, $this->tuning->channelShoreM) < $this->tuning->channelShoreM;
            if ($pivot) {
                $authority = max(0.82, $authority);
            }
            $cruisingYaw = Sailing::cruisingYawRate($hull, $loadFraction);
            $rate = $cruisingYaw * $authority;
            $chunks = max(1, (int) ceil(abs($delta) / deg2rad($this->tuning->turnChunkDeg) - 1e-9));
            $chunk = $delta / $chunks;
            $chunkMs = max(1, (int) ceil(abs($chunk) / $rate * 1000));
            // Track the unwrapped heading so each chunk aims at its exact end heading and
            // rounding w to 1e-6 does not accumulate over the turn.
            $heading = $start->h;
            for ($k = 1; $k <= $chunks && $usedMs < $availableMs; ++$k) {
                $w = round(($start->h + $chunk * $k - $heading) / ($chunkMs / 1000), 6);
                $ms = min($chunkMs, $availableMs - $usedMs);
                $way = Sailing::smoothWeight(($p->v - $hull->rowingSpeedMs) / ($steerageSpeed - $hull->rowingSpeedMs));
                $scale = Sailing::travelScale($this->voyage, $w, $cruisingYaw, $way);
                $next = $leg($ms, $w, $pivot ? 0.0 : $targetSpeed($p->h + $w * $chunkMs / 2000), $p->v, $scale);
                $legs[] = $next;
                $p = Trajectory::advance($p, $next, $ms / 1000);
                $heading += $w * $ms / 1000;
                $usedMs += $ms;
            }
        }
        if ($usedMs < $availableMs) {
            $legs[] = $leg($availableMs - $usedMs, 0.0, $targetSpeed($p->h), $p->v, $this->voyage->groundScale);
        }

        $path = new PlannedPath($t0, $start, $legs, $t0 + Trajectory::durationMs($legs), $end);

        // Shipping the oars to brake on a narrow approach must preserve
        // the same hull fit. clipAtCoast still enforces the rowing speed cap.
        return $this->clipAtCoast($path, $hull, $intent->rowing || $coastingAlongBank);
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

    /** Check the unpowered continuation with the same coast and close-rowing margins. */
    public function canStop(Pose $p, Hull $hull, float $coastSec, bool $rowing): bool
    {
        if ($p->v <= $this->tuning->stopSpeedMs) {
            return true;
        }
        // A straight coast to rest fits in a disc centred halfway along the
        // run. Its radius stays within the local chart cache even at full speed.
        $half = 0.5 * $this->voyage->groundScale * $coastSec * $p->v;
        $x = $p->x + $half * sin($p->h);
        $z = $p->z + $half * cos($p->h);
        $radius = $half + $hull->shoreClearanceM;
        if ($this->coast->edgeRoom($x, $z) >= $half && $this->coast->clearance($x, $z, $radius) >= $radius) {
            return true;
        }
        $ms = (int) ceil(1000 * $coastSec * log($p->v / $this->tuning->stopSpeedMs));
        $coast = Leg::rounded($ms, 0.0, 0.0, $coastSec, $this->voyage->groundScale);
        $path = new PlannedPath(0, $p, [$coast], $ms, PlannedPath::OPEN);

        return $this->clipAtCoast($path, $hull, $rowing, true)->endMs === $ms;
    }

    /** Cuts the plan back to the last sample before it enters a coastline ring or the edge margin. */
    private function clipAtCoast(PlannedPath $path, Hull $hull, bool $rowing, bool $continuation = false): PlannedPath
    {
        // A braking continuation starts at a checked water sample and has already tested its reach.
        if (!$continuation && $this->farFromEverything($path, $hull)) {
            return $path;
        }
        $topSpeed = $path->start->v;
        foreach ($path->legs as $leg) {
            $topSpeed = max($topSpeed, $leg->vt);
        }
        $closeRow = $rowing && $topSpeed <= $hull->rowingSpeedMs + 1e-4;
        $topWorldSpeed = $topSpeed * max($this->voyage->groundScale, $this->voyage->hardTurnScale);
        $stepMs = max(1, min($this->tuning->coastSampleMs, (int) floor($this->tuning->coastSampleMaxM / max(1e-9, $topWorldSpeed) * 1000)));
        // A saved ship inside the margin can always turn or move outwards.
        $room = $this->coast->clearance($path->start->x, $path->start->z, $hull->shoreClearanceM);
        $lastRoom = $continuation || null === $this->coast->check($path->start->x, $path->start->z) ? $room : 0.0;
        $previous = $path->t0;
        $t = $path->t0;
        while ($t < $path->endMs) {
            $t = min($t + $stepMs, $path->endMs);
            $p = $path->evaluate($t);
            // A sample shorter than the previous clearance cannot pass through a bank.
            $hit = $lastRoom > $topWorldSpeed * ($t - $previous) / 1000
                ? ($this->coast->edgeRoom($p->x, $p->z) < 0 ? CoastGuard::EDGE : null)
                : $this->coast->check($p->x, $p->z);
            $nextRoom = $this->coast->clearance($p->x, $p->z, $hull->shoreClearanceM);
            if ($nextRoom + 1e-6 < $room && (!$closeRow || !$this->fitsAlongBank($p, $hull, $nextRoom))) {
                $hit ??= CoastGuard::COAST;
            }
            $lastRoom = $nextRoom;
            $room = max($room, $nextRoom);
            if (null !== $hit) {
                return self::truncate($path, $previous - $path->t0, $hit);
            }
            $previous = $t;
        }

        return $path;
    }

    /**
     * At rowing speed the hull can pass alongside a bank without room to spin.
     * Cover the loaded hull capsule and its shoal allowance with three overlapping
     * discs. Half the probe spacing pads each radius to cover the gaps between them.
     */
    private function fitsAlongBank(Pose $p, Hull $hull, float $room): bool
    {
        $half = max(0.0, $hull->capsuleLengthM / 2 - $hull->capsuleRadiusM);
        $radius = ceil(hypot($hull->shoreClearanceM - $half, $half / 2));
        if ($room < $radius) {
            return false;
        }
        $dx = sin($p->h) * $half;
        $dz = cos($p->h) * $half;

        return $this->coast->clearance($p->x + $dx, $p->z + $dz, $radius) >= $radius
            && $this->coast->clearance($p->x - $dx, $p->z - $dz, $radius) >= $radius;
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
