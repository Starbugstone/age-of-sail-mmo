<?php

declare(strict_types=1);

namespace App\Movement;

use App\Captain\CaptainStore;
use App\Market\MarketRules;

/** An uncommissioned player can trial a hull. Commissioned ships resume with real cargo. */
final class TrialShipLoadout implements ShipLoadout
{
    public function __construct(private readonly MovementData $data, private readonly CaptainStore $captains, private readonly MarketRules $rules)
    {
    }

    public function forJoin(int $captainId, string $requestedHullId): ?Loadout
    {
        $hull = $this->data->hull($requestedHullId);

        if (null === $hull) {
            return null;
        }
        $state = $this->captains->snapshotOf($captainId);
        if (null !== $state && $state->activeHull !== $requestedHullId) {
            return null;
        }

        return new Loadout($hull, (int) round($this->rules->mass($state->hold ?? []) * 1000 / $hull->cargoCapacityKg));
    }
}
