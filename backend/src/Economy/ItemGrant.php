<?php

declare(strict_types=1);

namespace App\Economy;

/** A hull or outfit added to the captain's ship items, with the price paid (0 for the starter hull). */
final class ItemGrant
{
    public function __construct(
        public readonly string $itemId,
        public readonly int $pricePaidMinor,
    ) {
        if ($pricePaidMinor < 0) {
            throw new \InvalidArgumentException('An item price is not negative.');
        }
    }
}
