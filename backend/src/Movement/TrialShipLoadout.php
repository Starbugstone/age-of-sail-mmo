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
        $hull = $this->data->hull($requestedHullId);
        if (null === $hull || (null !== $state && $state->activeHull !== $requestedHullId)) {
            return null;
        }

        [$load, $flags] = $this->fittings->loadout($state, $this->rules->mass($state->hold ?? []), $hull->cargoCapacityKg);

        return new Loadout($this->data->hull($requestedHullId, $flags) ?? $hull, $load, $flags);
    }
}
