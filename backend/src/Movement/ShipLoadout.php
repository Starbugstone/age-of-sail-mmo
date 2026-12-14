<?php

declare(strict_types=1);

namespace App\Movement;

/** Supplies the hull and cargo that movement plans use. */
interface ShipLoadout
{
    /** Returns null when the captain cannot sail $requestedHullId. */
    public function forJoin(int $captainId, string $requestedHullId): ?Loadout;
}
