<?php

declare(strict_types=1);

namespace App\Movement;

/** Snapshot used only when issuing a live helm plan. Offline voyage replay never reads live actors. */
final class ShipTraffic
{
    private const NEAREST_PLAYERS = 16;

    public function __construct(
        private readonly MovementData $data,
        private readonly MovementStore $store,
        private readonly Shipping $shipping,
    ) {
    }

    /** @param array<int,array{plan:Plan,hullId:string}> $diversions */
    public function clip(PlannedPath $path, Hull $hull, string $scene, int $id, bool $guest, array $diversions = []): PlannedPath
    {
        $top = $path->start->v;
        foreach ($path->legs as $leg) {
            $top = max($top, $leg->vt);
        }
        if ($top <= 0 || !$path->legs) {
            return $path;
        }
        $at = $path->t0;
        $seconds = ($path->endMs - $at) / 1000;
        $reach = 31 + $top * $this->data->voyage()->groundScale * $seconds;
        $near = [];
        foreach ($this->store->contactPlans($scene, $at, $id, $guest, $path->start, $reach + 35 * $seconds) as $candidate) {
            $p = $candidate['plan']->evaluate($at);
            $range = hypot($p->x - $path->start->x, $p->z - $path->start->z);
            if ($range <= $reach + 35 * $seconds) {
                $near[] = [$range, $candidate['plan']->actorId, $candidate];
            }
        }
        sort($near);
        foreach (array_slice($near, 0, self::NEAREST_PLAYERS) as [, , $other]) {
            $target = $this->data->hull($other['hullId']);
            if (null !== $target) {
                $path = ShipContact::clip($path, $hull, $target, $other['plan'], $other['until']);
            }
        }
        foreach ($diversions as $crew) {
            $target = $this->data->hull($crew['hullId']);
            if ($target) {
                $path = ShipContact::clip($path, $hull, $target, $crew['plan'], $crew['plan']->endMs);
            }
        }
        foreach ($this->shipping->nearbyFleet($path->start, $at) as $merchant) {
            if ($merchant['range'] > $reach + 6 * $seconds) {
                break;
            }
            if (isset($diversions[-$merchant['ship']['id']])) {
                continue;
            }
            $target = $this->data->hull($merchant['ship']['hullId']);
            if (null === $target) {
                continue;
            }
            $sample = function (int $t) use ($merchant): Pose {
                $p = $this->shipping->position($merchant['lane'], $merchant['ship'], $t);

                return new Pose($p['x'], $p['z'], deg2rad($p['heading']), $p['knots'] * Sailing::MS_PER_KNOT);
            };
            $path = ShipContact::clip($path, $hull, $target, $sample, $path->endMs, true);
        }

        return $path;
    }
}
