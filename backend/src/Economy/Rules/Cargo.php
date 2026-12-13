<?php

declare(strict_types=1);

namespace App\Economy\Rules;

/** Hold mass and entrepôt stack arithmetic over `commodity id => whole units` maps. */
final class Cargo
{
    /** @param array<string, int> $hold */
    public static function massKg(EconomyCatalogue $catalogue, array $hold): int
    {
        $kg = 0;
        foreach ($hold as $id => $units) {
            $kg += $units * ($catalogue->commodity((string) $id)->unitMassKg ?? 0);
        }

        return $kg;
    }

    /**
     * Whole units of a commodity that still fit in the hold.
     *
     * @param array<string, int> $hold
     */
    public static function holdSpaceUnits(EconomyCatalogue $catalogue, array $hold, int $capacityKg, Commodity $commodity): int
    {
        return max(0, intdiv($capacityKg - self::massKg($catalogue, $hold), $commodity->unitMassKg));
    }

    /** @param array<string, int> $inventory */
    public static function occupiedSlots(EconomyCatalogue $catalogue, array $inventory): int
    {
        $slots = 0;
        foreach ($catalogue->commodities as $commodity) {
            $slots += intdiv(($inventory[$commodity->id] ?? 0) + $commodity->stackLimit - 1, $commodity->stackLimit);
        }

        return $slots;
    }

    /**
     * Whole units of a commodity the entrepôt still takes: free slots, plus the room left in
     * the commodity's partial stack.
     *
     * @param array<string, int> $inventory
     */
    public static function storeSpaceUnits(EconomyCatalogue $catalogue, array $inventory, Commodity $commodity): int
    {
        $partial = ($inventory[$commodity->id] ?? 0) % $commodity->stackLimit;

        return ($catalogue->entrepotSlots - self::occupiedSlots($catalogue, $inventory)) * $commodity->stackLimit
            + ($partial > 0 ? $commodity->stackLimit - $partial : 0);
    }

    /**
     * @param array<string, int> $inventory
     *
     * @return array<string, int>
     */
    public static function withUnits(array $inventory, string $id, int $delta): array
    {
        $units = ($inventory[$id] ?? 0) + $delta;
        if ($units > 0) {
            $inventory[$id] = $units;
        } else {
            unset($inventory[$id]);
        }

        return $inventory;
    }
}
