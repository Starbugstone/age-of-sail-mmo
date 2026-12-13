<?php

declare(strict_types=1);

namespace App\Movement;

/** Until fleets exist: any catalogue hull, empty hold (docs/movement-sync.md#api). */
final class TrialShipLoadout implements ShipLoadout
{
    public function __construct(private readonly MovementData $data)
    {
    }

    public function forJoin(int $userId, string $requestedHullId): ?Loadout
    {
        $hull = $this->data->hull($requestedHullId);

        return null === $hull ? null : new Loadout($hull, 0);
    }
}
