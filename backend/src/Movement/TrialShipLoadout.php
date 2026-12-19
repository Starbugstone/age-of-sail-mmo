<?php

declare(strict_types=1);

namespace App\Movement;

use App\Captain\CaptainStore;
use App\Market\MarketRules;
use App\Shipyard\Refits;

/** An uncommissioned player can trial a hull. Commissioned ships resume with real cargo. */
final class TrialShipLoadout implements ShipLoadout
{
    public function __construct(private readonly MovementData $data, private readonly CaptainStore $captains, private readonly MarketRules $rules, private readonly Refits $fittings)
    {
    }

    public function forJoin(int $captainId, string $requestedHullId): ?Loadout
    {
        $state = $this->captains->snapshotOf($captainId);
        $refits = Refits::of($state);
        $hull = $this->data->hull($requestedHullId, $refits);
        if (null === $hull || (null !== $state && $state->activeHull !== $requestedHullId)) {
            return null;
        }

        return new Loadout($hull, (int) round(($this->rules->mass($state->hold ?? []) + $this->fittings->mass($state)) * 1000 / $hull->cargoCapacityKg), $refits);
    }
}
