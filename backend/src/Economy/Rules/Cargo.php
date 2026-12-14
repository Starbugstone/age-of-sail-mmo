<?php

declare(strict_types=1);

namespace App\Economy\Rules;

/** Entrepôt stack arithmetic over `commodity id => whole units` maps, for the account page. */
final class Cargo
{
    /** @param array<string, int> $inventory */
    public static function occupiedSlots(EconomyCatalogue $catalogue, array $inventory): int
    {
        $slots = 0;
        foreach ($catalogue->commodities as $commodity) {
            $slots += intdiv(($inventory[$commodity->id] ?? 0) + $commodity->stackLimit - 1, $commodity->stackLimit);
        }

        return $slots;
    }
}
