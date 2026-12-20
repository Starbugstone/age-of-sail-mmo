<?php

declare(strict_types=1);

namespace App\Kraken;

use App\Movement\Leg;
use App\Movement\Plan;
use App\Movement\PlannedPath;
use App\Movement\Pose;
use App\Movement\ShipContact;
use App\Movement\Trajectory;

/** @phpstan-type Circle array{x:float|int,z:float|int,radiusM:float|int} */
final class HuntBoundary
{
    /** First millisecond at or outside the rim, including exits and re-entries within one turn.
     * @param Circle $area
     */
    public static function exitMs(array $area, Plan $plan, int $now): ?int
    {
        return self::crossing($area, $plan, $now, false);
    }

    /** Apply the drill's mantle clearance to an approaching live ship. A ship
     * already overlapping can always leave. Contact expires with this dive.
     */
    public static function clip(Plan $plan, Attack $pass, int $clearance, int $now, bool $fresh = false): Plan
    {
        if ($now >= $pass->diveMs || $now >= $plan->endMs || !$plan->legs) {
            return $plan;
        }
        // A new order is timed before the encounter lock. Check the entire
        // unpublished course, including time spent waiting for that lock.
        // A new breach must never rewrite a ship's already sailed path.
        $from = $fresh ? min($now, max($pass->startsMs, $plan->t0)) : $now;
        $circle = ['x' => $pass->x, 'z' => $pass->z, 'radiusM' => $clearance];
        $touch = self::crossing($circle, $plan, $from, true);
        if ($from === $touch) {
            $p = $plan->evaluate($from);
            $distance = hypot($p->x - $pass->x, $p->z - $pass->z);
            // A rounded position on the circle may leave, but must neither
            // move deeper into the mantle nor turn back through it afterwards.
            $inner = $outer = $circle;
            $inner['radiusM'] = $distance - 0.000001;
            $outer['radiusM'] += 0.000001;
            $deeper = $distance > 0.000001 ? self::crossing($inner, $plan, $from, true) : null;
            $clear = self::crossing($outer, $plan, $from, false);
            $touch = null !== $deeper && (null === $clear || $deeper < $clear)
                ? $deeper
                : (null === $clear ? null : self::crossing($circle, $plan, $clear, true));
        }
        if (null === $touch || $touch >= $pass->diveMs) {
            return $plan;
        }
        $p = $plan->start;
        if ($p->v < 0.05 && $from === $plan->t0 && 0.0 !== $plan->legs[0]->w && hypot($p->x - $pass->x, $p->z - $pass->z) <= $clearance + 0.1) {
            return self::pivot($plan, $pass);
        }
        $path = ShipContact::stop(new PlannedPath($plan->t0, $plan->start, $plan->legs, $plan->endMs, $plan->end), max($from, $touch - 1));

        return new Plan($plan->actorId, $plan->sceneId, $plan->epoch, $plan->rev + 1, $path->t0, $path->start, $path->legs, $path->endMs, $path->end, $plan->wind, $plan->intent, $pass->diveMs);
    }

    /** Keep the authorised turn without pushing the bow through the mantle.
     * Replan on the next poll once the ship points clear or the Kraken dives.
     */
    private static function pivot(Plan $plan, Attack $pass): Plan
    {
        $p = $plan->start;
        $start = new Pose($p->x, $p->z, $p->h, 0.0);
        $legs = [];
        $until = $plan->t0;
        $heading = $p->h;
        foreach ($plan->legs as $leg) {
            if (0.0 === $leg->w || $until >= $pass->diveMs) {
                break;
            }
            $ms = min($leg->ms, $pass->diveMs - $until);
            $legs[] = new Leg($ms, $leg->w, 0.0, $leg->tau, $leg->s);
            $until += $ms;
            $heading += $ms * $leg->w / 1000;
            if (($p->x - $pass->x) * sin($heading) + ($p->z - $pass->z) * cos($heading) > 0) {
                break;
            }
        }

        return new Plan($plan->actorId, $plan->sceneId, $plan->epoch, $plan->rev + 1, $plan->t0, $start, $legs, $until, ShipContact::END, $plan->wind, $plan->intent, $until);
    }

    /** @param Circle $area */
    private static function crossing(array $area, Plan $plan, int $now, bool $enter): ?int
    {
        $pose = $plan->evaluate($now);
        $gap = $area['radiusM'] - hypot($pose->x - $area['x'], $pose->z - $area['z']);
        if ($enter ? $gap >= 0 : $gap <= 0) {
            return $now;
        }
        $at = $plan->t0;
        $p = $plan->start;
        foreach ($plan->legs as $leg) {
            $first = max(0, $now - $at);
            $reach = max($p->v, $leg->vt) * $leg->s * $leg->ms / 1000;
            if ($leg->ms > $first && abs($area['radiusM'] - hypot($p->x - $area['x'], $p->z - $area['z'])) <= $reach) {
                $exit = self::onLeg($area, $p, $leg, $first, $enter);
                if (null !== $exit) {
                    return $at + $exit;
                }
            }
            $p = Trajectory::advance($p, $leg, $leg->ms / 1000);
            $at += $leg->ms;
        }

        return null;
    }

    /**
     * A distance-based time step collapses to one millisecond along a tangent.
     * Instead split the leg into intervals of monotone distance. With u the ship's
     * heading vector, q = (position - centre) · u has the sign of radial velocity.
     * On a constant-yaw leg with exponential speed, g = q' + q / tau is a sinusoid
     * at the yaw frequency. Between zeros of g, q * exp(t / tau) is monotone.
     * Bracket both turns at integer milliseconds, then bisect the first exit.
     *
     * @param Circle $area
     */
    private static function onLeg(array $area, Pose $p, Leg $leg, int $first, bool $enter): ?int
    {
        $pose = static fn (int $ms): Pose => Trajectory::advance($p, $leg, $ms / 1000);
        $crossed = static function (int $ms) use ($area, $pose, $enter): bool {
            $at = $pose($ms);
            $range = hypot($at->x - $area['x'], $at->z - $area['z']);

            return $enter ? $range <= $area['radiusM'] : $range >= $area['radiusM'];
        };
        if (!$enter && 0.0 === $leg->w) {
            return $crossed($leg->ms) ? self::change($first, $leg->ms, $crossed) : null;
        }
        $radial = static function (int $ms, bool $derivative = false) use ($pose, $area, $leg): bool {
            $at = $pose($ms);
            $dx = $at->x - $area['x'];
            $dz = $at->z - $area['z'];
            $q = $dx * sin($at->h) + $dz * cos($at->h);

            return $derivative
                ? $q / $leg->tau + $at->v * $leg->s + $leg->w * ($dx * cos($at->h) - $dz * sin($at->h)) > 0
                : $q > 0;
        };
        $turn = static fn (int $ms): bool => $radial($ms, true);
        $step = 0.0 === $leg->w ? $leg->ms : max(1, (int) floor(1000 * M_PI_2 / abs($leg->w)));
        for ($lo = $first; $lo < $leg->ms; $lo = $hi) {
            $hi = min($lo + $step, $leg->ms);
            $start = $lo;
            foreach (self::ends($lo, $hi, $turn) as $end) {
                foreach (self::ends($start, $end, $radial) as $ms) {
                    if ($crossed($ms)) {
                        return self::change($start, $ms, $crossed);
                    }
                    $start = $ms;
                }
            }
        }

        return null;
    }

    /** @param callable(int):bool $side
     * @return list<int>
     */
    private static function ends(int $lo, int $hi, callable $side): array
    {
        if ($hi - $lo <= 1 || $side($lo) === $side($hi)) {
            return [$hi];
        }
        $cut = self::change($lo, $hi, $side);

        return [$cut - 1, $cut, $hi];
    }

    /** @param callable(int):bool $side */
    private static function change(int $lo, int $hi, callable $side): int
    {
        $before = $side($lo);
        while ($hi - $lo > 1) {
            $mid = intdiv($lo + $hi, 2);
            if ($side($mid) === $before) {
                $lo = $mid;
            } else {
                $hi = $mid;
            }
        }

        return $hi;
    }
}
