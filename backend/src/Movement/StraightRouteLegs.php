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
            // A ship already closer to the shore (at a quay) may leave, but never get closer.
            $need = 0 === $leg ? min($margin, $coast->clearance($x, $z, $margin)) - 1e-6 : $margin;
            $length = hypot($wp['x'] - $x, $wp['z'] - $z);
            for ($d = 0.0;;) {
                $d = min($length, $d);
                $px = $length > 0 ? $x + ($wp['x'] - $x) * $d / $length : $x;
                $pz = $length > 0 ? $z + ($wp['z'] - $z) * $d / $length : $z;
                $room = $coast->clearance($px, $pz, self::SEARCH_M);
                if ($room < $need || $coast->onLand($px, $pz)) {
                    throw MovementException::routeBlocked($leg);
                }
                if ($d >= $length) {
                    break;
                }
                $d += max($tuning->coastSampleMaxM, $room - $margin);
            }
            $x = $wp['x'];
            $z = $wp['z'];
        }

        return $waypoints;
    }
}
