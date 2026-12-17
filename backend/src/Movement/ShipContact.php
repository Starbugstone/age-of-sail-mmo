<?php

declare(strict_types=1);

namespace App\Movement;

/** Clip only the approaching ship's already coast-checked path. No impulse crosses between players. */
final class ShipContact
{
    public const END = 'contact';
    public const HOLD_MS = 1500;
    private const FENDER_M = 0.15;
    private const RELEASE_M = 0.5;

    private function __construct()
    {
    }

    /** Signed distance between the waterline capsules. Same axes as hullSeparation in @aos/contracts. */
    public static function clearance(Pose $a, Hull $ha, Pose $b, Hull $hb): float
    {
        $x = $b->x - $a->x;
        $z = $b->z - $a->z;
        $la = $ha->capsuleLengthM / 2 - $ha->capsuleRadiusM;
        $lb = $hb->capsuleLengthM / 2 - $hb->capsuleRadiusM;
        $ax = $la * sin($a->h);
        $az = $la * cos($a->h);
        $bx = $lb * sin($b->h);
        $bz = $lb * cos($b->h);
        $gap = -INF;
        foreach ([[-$az, $ax], [-$bz, $bx], [$x + $bx + $ax, $z + $bz + $az], [$x + $bx - $ax, $z + $bz - $az],
            [$x - $bx + $ax, $z - $bz + $az], [$x - $bx - $ax, $z - $bz - $az]] as [$u, $v]) {
            $len = hypot($u, $v);
            if ($len > 1e-9) {
                $gap = max($gap, (abs($x * $u + $z * $v) - abs($ax * $u + $az * $v) - abs($bx * $u + $bz * $v)) / $len);
            }
        }

        return $gap - $ha->capsuleRadiusM - $hb->capsuleRadiusM;
    }

    /**
     * Advance by the distance the hulls can safely close, then narrow the first touch to 1 ms.
     * At close range 40 ms is below one coaster diameter even at the maximum combined speed.
     *
     * @param Plan|PlannedPath|(callable(int): Pose) $other
     */
    public static function clip(PlannedPath $path, Hull $hull, Hull $target, Plan|PlannedPath|callable $other, int $until, bool $merchant = false): PlannedPath
    {
        $end = min($path->endMs, $until);
        if ($other instanceof Plan || $other instanceof PlannedPath) {
            // A close parallel pass can otherwise spend the whole segment at the fine stride.
            // Straight legs move monotonically along their axes, even under acceleration.
            if (self::straight($path) && self::straight($other)) {
                $b = $other->evaluate($path->t0);
                if (self::outsideBeam($path->start, $hull, $b, $other->evaluate($end), $target)
                    || self::outsideBeam($b, $target, $path->start, $path->evaluate($end), $hull)) {
                    return $path;
                }
            }
            // Avoid first-class callable $other->evaluate(...) on PHP 8.3: php/php-src#26124.
            $other = static fn (int $t): Pose => $other->evaluate($t);
        }
        $radius = ($hull->capsuleLengthM + $target->capsuleLengthM) / 2;
        $previous = $t = $path->t0;
        while ($t <= $end) {
            $a = $path->evaluate($t);
            $b = $other($t);
            $gap = hypot($b->x - $a->x, $b->z - $a->z) - $radius;
            if ($gap <= 2) {
                $gap = self::clearance($a, $hull, $b, $target);
                // A shared berth, a reconnect inside another hull or a ship already checked by
                // its fenders must be able to leave. Never apply a second stop on departure.
                if ($t === $path->t0 && ($gap <= self::FENDER_M || ($a->v < 0.1 && $gap <= self::RELEASE_M))) {
                    return $path;
                }
                if ($gap < self::FENDER_M) {
                    while ($t - $previous > 1) {
                        $mid = intdiv($previous + $t, 2);
                        if (self::clearance($path->evaluate($mid), $hull, $other($mid), $target) < self::FENDER_M) {
                            $t = $mid;
                        } else {
                            $previous = $mid;
                        }
                    }
                    $a = $path->evaluate($previous);
                    $b = $other($previous);
                    // A ram from aft or a ship drifting over our position must not stop us.
                    $prior = $path->evaluate(max($path->t0, $previous - 50));
                    if (self::clearance($prior, $hull, $b, $target) <= self::clearance($a, $hull, $b, $target) + 1e-6) {
                        return $path;
                    }
                    // Moving merchants give way to traffic ahead when they have time to turn.
                    // A late cut across the bow, an overtake or a ship unloading still checks us.
                    if ($merchant && $b->v > 0 && $previous - $path->t0 >= 3000
                        && ($a->x - $b->x) * sin($b->h) + ($a->z - $b->z) * cos($b->h) > 0) {
                        return $path;
                    }

                    return self::stop($path, $previous);
                }
            }
            if ($t === $end) {
                break;
            }
            $previous = $t;
            // Both ground speeds plus the speed of the turning tips are below 90 m/s.
            $t = min($end, $t + max(40, (int) floor(1000 * ($gap - self::FENDER_M) / 90)));
        }

        return $path;
    }

    private static function straight(Plan|PlannedPath $path): bool
    {
        foreach ($path->legs as $leg) {
            if (0.0 !== $leg->w) {
                return false;
            }
        }

        return true;
    }

    private static function outsideBeam(Pose $a, Hull $hull, Pose $b, Pose $end, Hull $target): bool
    {
        $x = cos($a->h);
        $z = -sin($a->h);
        $startSide = ($b->x - $a->x) * $x + ($b->z - $a->z) * $z;
        $endSide = ($end->x - $a->x) * $x + ($end->z - $a->z) * $z;
        $room = $hull->capsuleRadiusM + $target->capsuleRadiusM + self::FENDER_M
            + abs(sin($b->h - $a->h)) * ($target->capsuleLengthM / 2 - $target->capsuleRadiusM);

        return min($startSide, $endSide) > $room || max($startSide, $endSide) < -$room;
    }

    private static function stop(PlannedPath $path, int $at): PlannedPath
    {
        $legs = [];
        $left = $at - $path->t0;
        foreach ($path->legs as $leg) {
            if ($left <= 0) {
                break;
            }
            $legs[] = $leg->ms <= $left ? $leg : $leg->withMs($left);
            $left -= $leg->ms;
        }

        return new PlannedPath($path->t0, $path->start, $legs, $at, self::END);
    }
}
