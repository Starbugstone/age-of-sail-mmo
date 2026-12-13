<?php

declare(strict_types=1);

namespace App\Economy\Rules;

final readonly class Quote
{
    public function __construct(
        public int $unitPriceMinor,
        public int $totalMinor,
    ) {
    }
}
