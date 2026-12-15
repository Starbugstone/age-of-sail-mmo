<?php

declare(strict_types=1);

namespace App\Movement;

/**
 * What a captain ordered for one voyage (docs/movement-sync.md#offline-voyages): the start pose
 * and time, the validated waypoints, the sail setting and the hull and load it sails with. A
 * voyage never changes once set; a new route is a new course with a higher $rev.
 *
 * @phpstan-type Waypoint array{x: float, z: float}
 */
final class VoyageCourse
{
    /** @param non-empty-list<Waypoint> $waypoints */
    public function __construct(
        /** The movement actor id: plans built from the course carry it. */
        public readonly int $actorId,
        public readonly string $sceneId,
        public readonly int $rev,
        public readonly int $t0,
        public readonly Pose $start,
        public readonly array $waypoints,
        public readonly string $sails,
        public readonly string $hullId,
        public readonly int $loadPermille,
        public readonly int $refits = 0,
    ) {
    }

    /**
     * Identity for memoised evaluations. It hashes every input, so a reused user id or revision
     * (a reset database) can never pick up another voyage's cached checkpoint.
     */
    public function key(): string
    {
        return hash('xxh128', json_encode([$this->actorId, $this->sceneId, $this->rev, $this->t0, $this->start->toArray(), $this->waypoints, $this->sails, $this->hullId, $this->loadPermille, $this->refits], \JSON_THROW_ON_ERROR | \JSON_PRESERVE_ZERO_FRACTION));
    }

    /** Route length from the start pose through every waypoint, world metres. */
    public function lengthM(): float
    {
        return self::pathLength($this->start->x, $this->start->z, $this->waypoints, 0);
    }

    /**
     * Distance from (x, z) to waypoint $index, then along the remaining waypoints.
     *
     * @param list<Waypoint> $waypoints
     */
    public static function pathLength(float $x, float $z, array $waypoints, int $index): float
    {
        $total = 0.0;
        for ($i = $index, $n = \count($waypoints); $i < $n; ++$i) {
            $total += hypot($waypoints[$i]['x'] - $x, $waypoints[$i]['z'] - $z);
            $x = $waypoints[$i]['x'];
            $z = $waypoints[$i]['z'];
        }

        return $total;
    }
}
