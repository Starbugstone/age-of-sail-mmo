<?php

declare(strict_types=1);

namespace App\Market;

/**
 * What the captain paid for the units in one store, by the average-cost method: a purchase adds
 * its total, a sale or transfer takes out its proportional share (rounded down), a catch adds
 * nothing. null means unrecorded: cargo held before costs were recorded. Taking units out of an
 * unrecorded store leaves it unrecorded. Adding units to a store that already holds some counts
 * any unrecorded side as 0, so the store gets a recorded cost and a true new average: 6
 * unrecorded crates plus 2 bought for 800 make 8 that cost 800. Unrecorded units moved into an
 * empty store stay unrecorded. Mirrored by costAfter() in frontend/apps/ocean-lab/src/atlas/markets.ts.
 */
final class CostBasis
{
    /** Cost of $units taken out of a store holding $held units that cost $cost in all. */
    public static function share(?int $cost, int $held, int $units): ?int
    {
        return null === $cost || $held <= 0 ? null : intdiv($cost * min($units, $held), $held);
    }

    /**
     * Cost of a store after $delta units move: $paid is what added units cost (null if unrecorded).
     * Returns null when the store is left empty or the result is unrecorded.
     */
    public static function after(?int $cost, int $held, int $delta, ?int $paid = 0): ?int
    {
        $units = $held + $delta;
        if ($units <= 0) {
            return null;
        }
        if (0 === $delta) {
            return $cost;
        }
        if ($delta > 0) {
            return 0 === $held ? $paid : ($cost ?? 0) + ($paid ?? 0);
        }
        $out = self::share($cost, $held, -$delta);

        return null === $cost || null === $out ? null : $cost - $out;
    }
}
