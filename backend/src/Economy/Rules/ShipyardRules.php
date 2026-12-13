<?php

declare(strict_types=1);

namespace App\Economy\Rules;

/**
 * Buys an outfit or a hull at a berth, or switches for free to a hull the captain owns. Same
 * decisions as `yardOrder` in frontend/packages/trade-lab/src/shipyard.ts
 * (shared/data/economy/shipyard-parity.json).
 */
final readonly class ShipyardRules
{
    public function __construct(private EconomyCatalogue $catalogue)
    {
    }

    public function order(RuleState $state, string $itemId): Outcome|Refusal
    {
        $berth = $state->berth;
        if (null === $berth || !$this->catalogue->hasSettlement($berth)) {
            return new Refusal(Refusal::NOT_DOCKED, 'Dock to visit the shipyard.');
        }
        $listPrice = $this->catalogue->itemPrice($itemId);
        if (null === $listPrice) {
            return new Refusal(Refusal::UNKNOWN_ITEM, 'Unknown shipyard order.');
        }
        $owned = $state->owns($itemId);
        $capacityKg = $this->catalogue->hullCapacityKg($itemId);
        $isHull = null !== $capacityKg;
        if ($owned && (!$isHull || $state->activeHull === $itemId)) {
            return new Refusal(Refusal::ALREADY_EQUIPPED, 'Already equipped.');
        }
        if ($isHull && Cargo::massKg($this->catalogue, $state->hold) > $capacityKg) {
            return new Refusal(Refusal::CARGO_TOO_HEAVY, 'Store or sell cargo before changing to this smaller hold.');
        }
        $price = $owned ? 0 : $listPrice;
        if ($state->purseMinor < $price) {
            return new Refusal(Refusal::INSUFFICIENT_FUNDS, 'Not enough silver.');
        }

        $purse = $state->purseMinor - $price;
        $activeHull = $isHull ? $itemId : $state->activeHull;

        return new Outcome(
            $state->with(purseMinor: $purse, activeHull: $activeHull, ownedItems: $owned ? $state->ownedItems : [...$state->ownedItems, $itemId]),
            [
                'itemId' => $itemId,
                'kind' => $isHull ? 'hull' : 'outfit',
                'settlementId' => $berth,
                'purchased' => !$owned,
                'pricePaidMinor' => $price,
                'purseAfterMinor' => $purse,
                'activeHull' => $activeHull,
            ],
            $price > 0 ? [new LedgerLine(LedgerLine::PURSE, LedgerLine::SILVER, -$price, 'yard:'.$berth)] : [],
        );
    }
}
