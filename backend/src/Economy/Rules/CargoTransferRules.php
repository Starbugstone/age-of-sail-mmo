<?php

declare(strict_types=1);

namespace App\Economy\Rules;

/**
 * Moves cargo between the hold and the captain's entrepôt at a berth. No silver moves. Same
 * decisions as `transferCargo` in frontend/packages/trade-lab/src/inventory.ts
 * (shared/data/economy/transfer-parity.json).
 */
final readonly class CargoTransferRules
{
    public const COUNTERPARTY = 'store:transfer';

    public function __construct(private EconomyCatalogue $catalogue)
    {
    }

    public function transfer(RuleState $state, TransferDirection $direction, string $commodityId, int|float $quantity): Outcome|Refusal
    {
        $berth = $state->berth;
        if (null === $berth || !$this->catalogue->hasSettlement($berth)) {
            return new Refusal(Refusal::NOT_DOCKED, 'Dock to use your entrepôt.');
        }
        $commodity = $this->catalogue->commodity($commodityId);
        if (null === $commodity) {
            return new Refusal(Refusal::UNKNOWN_COMMODITY, 'Unknown transfer.');
        }
        $deposit = TransferDirection::Deposit === $direction;
        $available = ($deposit ? $state->hold : $state->entrepot)[$commodity->id] ?? 0;
        if (!\is_int($quantity) || $quantity < 1) {
            return new Refusal(Refusal::INVALID_QUANTITY, 'Choose a whole number of available units.');
        }
        if ($quantity > $available) {
            return new Refusal(Refusal::NOT_ENOUGH_CARGO, 'Choose a whole number of available units.');
        }
        if ($deposit && $quantity > Cargo::storeSpaceUnits($this->catalogue, $state->entrepot, $commodity)) {
            return new Refusal(Refusal::ENTREPOT_FULL, 'Not enough space in the entrepôt.');
        }
        $capacityKg = $this->catalogue->hullCapacityKg($state->activeHull) ?? 0;
        if (!$deposit && $quantity > Cargo::holdSpaceUnits($this->catalogue, $state->hold, $capacityKg, $commodity)) {
            return new Refusal(Refusal::HOLD_FULL, 'Not enough room in the hold.');
        }

        $toStore = $deposit ? $quantity : -$quantity;
        $hold = Cargo::withUnits($state->hold, $commodity->id, -$toStore);
        $entrepot = Cargo::withUnits($state->entrepot, $commodity->id, $toStore);

        return new Outcome(
            $state->with(hold: $hold, entrepot: $entrepot, guide: self::guide($state->guide, $commodity->id, $toStore)),
            [
                'direction' => $direction->value,
                'settlementId' => $berth,
                'commodityId' => $commodity->id,
                'quantity' => $quantity,
                'heldAfter' => $hold[$commodity->id] ?? 0,
                'storedAfter' => $entrepot[$commodity->id] ?? 0,
                'holdMassAfterKg' => Cargo::massKg($this->catalogue, $hold),
            ],
            [
                new LedgerLine(LedgerLine::HOLD, $commodity->id, -$toStore, self::COUNTERPARTY),
                new LedgerLine(LedgerLine::ENTREPOT, $commodity->id, $toStore, self::COUNTERPARTY),
            ],
        );
    }

    /** Guide jars follow the cargo: only jars bought at the guide's origin are counted on either side. */
    private static function guide(GuideCounters $guide, string $commodityId, int $toStore): GuideCounters
    {
        if ($guide->done()) {
            return new GuideCounters($guide->oilUnits, $guide->profitMinor, 0);
        }
        if (EconomyCatalogue::GUIDE_COMMODITY !== $commodityId) {
            return $guide;
        }
        $tracked = $toStore > 0 ? min($toStore, $guide->oilUnits) : -min(-$toStore, $guide->storedOilUnits);

        return new GuideCounters($guide->oilUnits - $tracked, 0, $guide->storedOilUnits + $tracked);
    }
}
