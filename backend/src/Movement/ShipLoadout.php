<?php

declare(strict_types=1);

namespace App\Movement;

/**
 * Supplies the hull and cargo that movement plans use. The trial implementation trusts the
 * requested hull; durable fleet state will replace it without changing the planner.
 */
interface ShipLoadout
{
    /** Returns null when the captain cannot sail $requestedHullId. */
    public function forJoin(int $userId, string $requestedHullId): ?Loadout;
}
