<?php

declare(strict_types=1);

namespace App\Movement;

/**
 * Turns the waypoints a captain ordered into the route a voyage sails, checked against the
 * coast (docs/movement-sync.md#route-validation). The server is the authority: a leg that
 * crosses land or the shore margin is refused with `route_blocked` and its index, never clipped
 * silently. A land-avoiding route planner can implement this later and return extra waypoints.
 *
 * @phpstan-import-type Waypoint from VoyageCourse
 */
interface RouteLegs
{
    /**
     * @param non-empty-list<Waypoint> $waypoints in order; leg 0 runs from $from to the first
     *
     * @return non-empty-list<Waypoint>
     *
     * @throws MovementException route_blocked, with the index of the first refused leg
     */
    public function route(Pose $from, array $waypoints, Hull $hull): array;
}
