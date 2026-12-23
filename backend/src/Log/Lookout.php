<?php

declare(strict_types=1);

namespace App\Log;

use App\Movement\MovementData;
use App\Movement\MovementStore;
use App\Movement\Pose;
use App\World\WorldMap;

/**
 * What a captain's ship is doing and what is in sight of her, from her stored plan at the server's
 * time. The browser never says where it is or what it saw.
 *
 * @phpstan-import-type MovementRow from MovementStore
 * @phpstan-import-type Deed from LogRules
 */
final class Lookout
{
    public function __construct(private readonly MovementData $data, private readonly WorldMap $world, private readonly LogRules $rules, private readonly WildlifeSchedule $wildlife)
    {
    }

    /**
     * @param MovementRow $ship
     *
     * @return array{string, list<Deed>} the nearest port and what the lookout reports
     */
    public function report(array $ship, int $now): array
    {
        $pose = $ship['plan']->evaluate(min($now, $ship['plan_end_ms']));
        [$port, $away] = $this->nearestPort($pose);
        $sight = $this->rules->sight;
        $visit = $ship['town_walk'] ?? null;
        $deeds = [];
        if (null !== $visit) {
            // An outpost visit is a deed once provisions are landed, which leaves a receipt.
            if (!isset($visit['outpost']) && \is_string($visit['port'] ?? null)) {
                $deeds[] = ['type' => 'port', 'id' => $visit['port']];
            }
        } else {
            if ($pose->v >= $sight['underWayKn'] * 1852 / 3600) {
                $deeds[] = ['type' => 'sail'];
            }
            if ($away > $sight['clearOfPortM'] && $this->data->solarElevationDeg($pose->x, $pose->z, $now) < $sight['nightBelowDeg']) {
                $deeds[] = ['type' => 'night'];
            }
        }
        if ($away < $sight['landmarkM'] && $this->rules->isGreatPort($port)) {
            $deeds[] = ['type' => 'landmark', 'id' => $port];
        }
        foreach ($this->rules->places() as $id => $place) {
            if (hypot($place['x'] - $pose->x, $place['z'] - $pose->z) <= $sight['placeM']) {
                $deeds[] = ['type' => 'place', 'id' => $id];
            }
        }
        $sea = $ship['plan']->wind['sea'];
        foreach ($this->wildlife->near($pose->x, $pose->z, $now, $sea, $this->data->solarHour($pose->x, $now), $sight['speciesM']) as $id) {
            $deeds[] = ['type' => 'species', 'id' => $id];
        }

        return [$port, $deeds];
    }

    /** @return array{string, float} */
    public function nearestPort(Pose $pose): array
    {
        $best = ['', \INF];
        foreach ($this->world->settlements() as $id => $port) {
            $away = hypot($port['quay']['x'] - $pose->x, $port['quay']['z'] - $pose->z);
            if ($away < $best[1]) {
                $best = [$id, $away];
            }
        }

        return $best;
    }
}
