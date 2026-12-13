<?php

declare(strict_types=1);

namespace App\Economy\Rules;

/**
 * First-delivery guide progress: olive oil bought in Velastra that is aboard (`oilUnits`) or in
 * the entrepôt (`storedOilUnits`), and the margin of the first matched sale (`profitMinor`).
 */
final readonly class GuideCounters
{
    public function __construct(
        public int $oilUnits = 0,
        public int $profitMinor = 0,
        public int $storedOilUnits = 0,
    ) {
    }

    public function done(): bool
    {
        return 0 !== $this->profitMinor;
    }
}
