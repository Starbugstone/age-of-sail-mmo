<?php

declare(strict_types=1);

namespace App\Movement;

/** The ship a captain sails and how full its hold is, in thousandths of cargo capacity. */
final class Loadout
{
    public function __construct(
        public readonly Hull $hull,
        public readonly int $loadPermille,
        public readonly int $refits = 0,
    ) {
    }

    public function loadFraction(): float
    {
        return $this->loadPermille / 1000;
    }
}
