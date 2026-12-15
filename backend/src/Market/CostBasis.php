<?php

declare(strict_types=1);

namespace App\Market;

/**
 * What the captain paid for the units in one store, by the average-cost method: a purchase adds
 * its total, a sale or transfer takes out its proportional share (rounded down), a catch adds
 * nothing. null means unknown: cargo held before costs were recorded. Unknown stays unknown until
 * the store empties. Mirrored by costAfter() in frontend/apps/ocean-lab/src/atlas/markets.ts.
 */
final class CostBasis
{
    /** Cost of $units taken out of a store holding $held units that cost $cost in all. */
    public static function share(?int $cost, int $held, int $units): ?int
    {
        return null === $cost || $held <= 0 ? null : intdiv($cost * min($units, $held), $held);
    }

    /**
     * Cost of a store after $delta units move: $paid is what added units cost (null if unknown).
     * Returns null when the store is left empty or the result is unknown.
     */
    public static function after(?int $cost, int $held, int $delta, ?int $paid = 0): ?int
    {
        $units = $held + $delta;
        if ($units <= 0) {
            return null;
        }
        if ($delta >= 0) {
            return 0 === $held ? $paid : (null === $cost || null === $paid ? null : $cost + $paid);
        }
        $out = self::share($cost, $held, -$delta);

        return null === $cost || null === $out ? null : $cost - $out;
    }
}
