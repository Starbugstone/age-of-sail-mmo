<?php

declare(strict_types=1);

namespace App\Movement;

/**
 * Closed-form plan evaluator (docs/movement-sync.md#trajectory). A line-for-line port of
 * tools/sailing/trajectory-parity.mjs; PHPUnit replays shared/data/sailing/trajectory-parity.json.
 */
final class Trajectory
{
    private function __construct()
    {
    }

    /** @param list<Leg> $legs */
    public static function evaluate(int $t0, Pose $start, array $legs, int $tMs): Pose
    {
        $endMs = $t0 + self::durationMs($legs);
        $remaining = min(max($tMs - $t0, 0), $endMs - $t0);
        $p = $start;
        foreach ($legs as $leg) {
            if ($remaining <= 0) {
                break;
            }
            $ms = min($remaining, $leg->ms);
            $p = self::advance($p, $leg, $ms / 1000);
            $remaining -= $ms;
        }

        return $tMs >= $endMs ? new Pose($p->x, $p->z, $p->h, 0.0, false) : new Pose($p->x, $p->z, $p->h, $p->v, true);
    }

    /** @param list<Leg> $legs */
    public static function durationMs(array $legs): int
    {
        return array_sum(array_map(static fn (Leg $leg): int => $leg->ms, $legs));
    }

    /** Pose after $t seconds of $leg. */
    public static function advance(Pose $p, Leg $leg, float $t): Pose
    {
        [$r0, $i0] = self::integral(0.0, $leg->w, $t);
        [$r1, $i1] = self::integral(1 / $leg->tau, $leg->w, $t);
        $dv = $p->v - $leg->vt;
        $sr = $leg->vt * $r0 + $dv * $r1;
        $si = $leg->vt * $i0 + $dv * $i1;
        $c = cos($p->h);
        $s = sin($p->h);

        return new Pose(
            $p->x + $leg->s * ($s * $sr + $c * $si),
            $p->z + $leg->s * ($c * $sr - $s * $si),
            Sailing::wrap($p->h + $leg->w * $t),
            $leg->vt + $dv * exp(-$t / $leg->tau),
        );
    }

    /**
     * ∫0^T e^{(−a + iω)s} ds as [re, im].
     *
     * @return array{float, float}
     */
    private static function integral(float $a, float $w, float $t): array
    {
        $cr = -$a;
        $ci = $w;
        if (hypot($cr, $ci) * $t < 1e-6) {
            return [$t + ($cr * $t * $t) / 2, ($ci * $t * $t) / 2];
        }
        $e = exp($cr * $t);
        $nr = $e * cos($ci * $t) - 1;
        $ni = $e * sin($ci * $t);
        $d = $cr * $cr + $ci * $ci;

        return [($nr * $cr + $ni * $ci) / $d, ($ni * $cr - $nr * $ci) / $d];
    }
}
