<?php

declare(strict_types=1);

namespace App\Movement;

/**
 * Straight legs between the ordered waypoints. Each leg is walked from its start: at a point
 * with shore clearance c (searched up to SEARCH_M) the next point is c − margin further on, and
 * never less than coastSampleMaxM. Clearance changes no faster than distance, so open water is
 * crossed in long strides and a leg near the shore is sampled at coastSampleMaxM.
 *
 * @phpstan-import-type Waypoint from VoyageCourse
 */
final class StraightRouteLegs implements RouteLegs
{
    private const SEARCH_M = 1000.0;

    public function __construct(private readonly MovementData $data)
    {
    }

    public function route(Pose $from, array $waypoints, Hull $hull): array
    {
        $tuning = $this->data->tuning();
        $coast = $this->data->coastGuard();
        $margin = max($tuning->voyageShoreMarginM, $hull->shoreClearanceM);
        $x = $from->x;
        $z = $from->z;
        foreach ($waypoints as $leg => $wp) {
            if (null !== $coast->check($wp['x'], $wp['z'])) {
                throw MovementException::routeBlocked($leg);
            }
            // A ship inside the margin may leave it, never use that reduced
            // clearance for a destination or the rest of a long leg.
            $startRoom = 0 === $leg ? $coast->clearance($x, $z, $margin) : $margin;
            $length = hypot($wp['x'] - $x, $wp['z'] - $z);
            $exitAt = $startRoom < $margin ? min($length, $tuning->channelShoreM) : 0.0;
            for ($d = 0.0;;) {
                $d = min($length, $d);
                $px = $length > 0 ? $x + ($wp['x'] - $x) * $d / $length : $x;
                $pz = $length > 0 ? $z + ($wp['z'] - $z) * $d / $length : $z;
                $room = $coast->clearance($px, $pz, self::SEARCH_M);
                $need = $d < $exitAt ? $startRoom - 1e-6 : $margin;
                if ($room < $need || $coast->onLand($px, $pz)) {
                    throw MovementException::routeBlocked($leg);
                }
                if ($d >= $length) {
                    break;
                }
                $next = $d + max($tuning->coastSampleMaxM, $room - $margin);
                $d = $d < $exitAt ? min($next, $exitAt) : $next;
            }
            $x = $wp['x'];
            $z = $wp['z'];
        }

        return $waypoints;
    }
}
