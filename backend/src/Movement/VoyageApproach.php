<?php

declare(strict_types=1);

namespace App\Movement;

/** Time the same changes of sail as the local pilot, inside a server voyage step. */
final class VoyageApproach
{
    public readonly float $coastSec;
    private readonly float $reefAtM;

    public function __construct(
        private readonly Tuning $tuning,
        private readonly Voyage $voyage,
        private readonly Hull $hull,
        float $load,
    ) {
        $inertia = Sailing::inertia(Sailing::massRatio($hull, $load));
        $this->coastSec = round(Sailing::responseTimeSec($hull, $voyage, $inertia, 'furled', true), 6);
        $this->reefAtM = $this->runOut($hull->maxSpeedMs) + $voyage->groundScale * $hull->maxSpeedMs * $tuning->sailChangeSec;
    }

    /** Integral of the planner's furled speed curve down to the local pilot's stop speed. */
    private function runOut(float $speed): float
    {
        return $this->voyage->groundScale * $this->coastSec * max(0.0, $speed - $this->tuning->stopSpeedMs);
    }

    /** A diversion on the last leg must also respect the stopping point. */
    public function brakingDistanceReached(Pose $p, float $distance): bool
    {
        return $distance <= max($this->tuning->stopRadiusM, $this->runOut($p->v) + 0.1);
    }

    public function trim(Intent $order, Pose $p, float $distance, bool $starting, bool $channel): Intent
    {
        if ($distance <= $this->reefAtM) {
            $turn = abs(Sailing::angleDelta($p->h, deg2rad($order->headingDeg)));
            // Within the stopping distance, take all way off. Leave the helm alone
            // inside the circle so a slight overrun doesn't spin the ship around.
            if ($distance <= $this->tuning->stopRadiusM) {
                return Intent::hold($p->h);
            }
            // The channel planner already pivots on opposed sweeps before pulling.
            $lineUp = !$channel && $distance <= $this->runOut($this->hull->maxSpeedMs) && $turn > M_PI / 12;
            if ($this->brakingDistanceReached($p, $distance) || $lineUp) {
                return new Intent(0, $order->headingDeg, 'furled', false);
            }
            // A turn can shorten the coast. Finish the last few metres under sweeps.
            if ($distance < 2 * $this->hull->capsuleLengthM && $p->v <= $this->hull->rowingSpeedMs) {
                return new Intent(0, $order->headingDeg, 'furled', true);
            }
        }
        if ('full' === $order->sails && ($starting || $distance <= $this->reefAtM)) {
            return new Intent(0, $order->headingDeg, 'reefed', false);
        }

        return $order;
    }

    /**
     * Time to the next rig or helm decision. A turn changes
     * the bearing and the ground scale, so sight the mark again after turning.
     *
     * @param list<Leg> $legs
     */
    public function changeMs(Pose $p, array $legs, Intent $order, float $distance, bool $final): int
    {
        $total = Trajectory::durationMs($legs);
        $reach = $total / 1000 * $this->voyage->groundScale * max($p->v, $this->hull->maxSpeedMs);
        $liningUp = 'furled' === $order->sails && !$order->rowing && $p->v < 0.8;
        if (0 === $total || (!$liningUp && $distance > $reach + ($final ? $this->reefAtM : 0))) {
            return $total;
        }
        $coasting = $final && 'furled' === $order->sails && !$order->rowing;
        if ($coasting && $p->v > $this->tuning->stopSpeedMs) {
            $total = min($total, (int) ceil(1000 * $this->coastSec * log($p->v / $this->tuning->stopSpeedMs)));
        }
        $turnMs = 0;
        foreach ($legs as $leg) {
            if (0.0 === $leg->w) {
                break;
            }
            $turnMs += $leg->ms;
        }
        if ($turnMs > 0) {
            // While slowing down, repeatedly re-aiming at the same mark can
            // produce ever smaller turns. Check the coast through one full
            // sample before steering again. A stationary pivot still ends on time.
            if ($coasting && $p->v > $this->tuning->stopSpeedMs) {
                $turnMs = max($turnMs, $this->tuning->coastSampleMs);
            }

            return min($total, $turnMs);
        }
        if (!$final || $coasting) {
            return $total;
        }

        // A straight run can reach the reef or furl point between two polls.
        // Include acceleration during the run, retaining the speed at its end.
        $leg = $legs[0];
        $reef = 'full' === $order->sails;
        $reached = function (int $ms) use ($p, $leg, $distance, $reef): bool {
            $q = Trajectory::advance($p, $leg, $ms / 1000);
            $reserve = $reef ? $this->reefAtM : $this->runOut($q->v);

            return hypot($q->x - $p->x, $q->z - $p->z) + $reserve >= $distance;
        };
        if (!$reached($total)) {
            return $total;
        }
        $lo = 0;
        $hi = $total;
        while ($hi - $lo > 1) {
            $mid = intdiv($lo + $hi, 2);
            if ($reached($mid)) {
                $hi = $mid;
            } else {
                $lo = $mid;
            }
        }

        return $hi;
    }
}
