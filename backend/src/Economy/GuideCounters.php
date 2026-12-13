<?php

declare(strict_types=1);

namespace App\Economy;

/** Tutorial progress of the first trading lesson (docs/economy.md "Local shipyard"). No payout. */
final class GuideCounters
{
    public function __construct(
        public readonly int $oilUnits,
        public readonly int $storedOilUnits,
        public readonly int $profitMinor,
    ) {
        if ($oilUnits < 0 || $storedOilUnits < 0 || $profitMinor < 0) {
            throw new \InvalidArgumentException('Guide counters are not negative.');
        }
    }
}
