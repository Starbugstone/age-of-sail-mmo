<?php

declare(strict_types=1);

namespace App\Duel;

use App\Movement\Hull;
use App\Movement\Pose;

final class Broadside
{
    private function __construct()
    {
    }

    /**
     * First contact along the shot ray with the same waterline capsule as ShipContact.
     * Work in the defender's local coordinates. Intersect the two straight sides and
     * both round caps. Infinity means a miss. The ray is capped by the gun's range later.
     */
    public static function contact(Pose $from, float $angle, Pose $target, Hull $hull): float
    {
        $dx = $from->x - $target->x;
        $dz = $from->z - $target->z;
        $x = $dx * cos($target->h) - $dz * sin($target->h);
        $z = $dx * sin($target->h) + $dz * cos($target->h);
        $u = sin($angle - $target->h);
        $v = cos($angle - $target->h);
        $r = $hull->capsuleRadiusM;
        $half = $hull->capsuleLengthM / 2 - $r;
        if (hypot($x, max(0, abs($z) - $half)) <= $r) {
            return 0.0;
        }
        $first = INF;
        if (abs($u) > 1e-9) {
            foreach ([-$r, $r] as $side) {
                $t = ($side - $x) / $u;
                if ($t >= 0 && abs($z + $v * $t) <= $half) {
                    $first = min($t, $first);
                }
            }
        }
        foreach ([-$half, $half] as $cap) {
            $along = -$x * $u - ($z - $cap) * $v;
            $across = $x * $v - ($z - $cap) * $u;
            if ($along >= 0 && abs($across) <= $r) {
                $first = min($first, $along - sqrt(max(0, $r ** 2 - $across ** 2)));
            }
        }

        return $first;
    }
}
