<?php

declare(strict_types=1);

namespace App\Economy\Rules;

/** Integer minor units per unit: the captain pays `buy` and receives `sell`. */
final readonly class PricePair
{
    public function __construct(
        public int $buy,
        public int $sell,
    ) {
    }
}
