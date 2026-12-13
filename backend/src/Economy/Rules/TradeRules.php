<?php

declare(strict_types=1);

namespace App\Economy\Rules;

/**
 * Fixed-price trade at the captain's berth. Same decisions as `quoteTrade` and `executeTrade`
 * in frontend/packages/trade-lab/src/rules.ts (shared/data/economy/trade-parity.json).
 */
final readonly class TradeRules
{
    public function __construct(private EconomyCatalogue $catalogue)
    {
    }

    /** Price and total at a settlement. Checks only the arithmetic bounds, not the captain. */
    public function quote(string $settlementId, TradeSide $side, string $commodityId, int|float $quantity): Quote|Refusal
    {
        $price = $this->catalogue->price($settlementId, $commodityId);
        if (null === $price) {
            return new Refusal(Refusal::NO_PRICE, \sprintf('Nothing to trade in %s here.', $commodityId));
        }
        if (!\is_int($quantity) || $quantity < 1 || $quantity > EconomyCatalogue::MAX_TRADE_UNITS) {
            return new Refusal(Refusal::INVALID_QUANTITY, \sprintf('Trade between 1 and %d units.', EconomyCatalogue::MAX_TRADE_UNITS));
        }
        $unit = TradeSide::Buy === $side ? $price->buy : $price->sell;
        $total = $unit * $quantity;
        if ($total > EconomyCatalogue::MAX_MINOR) {
            return new Refusal(Refusal::INVALID_QUANTITY, 'That order is too large.');
        }

        return new Quote($unit, $total);
    }

    /** One trade at the berth: the outcome carries every change, a refusal means none. */
    public function execute(RuleState $state, TradeSide $side, string $commodityId, int|float $quantity): Outcome|Refusal
    {
        $berth = $state->berth;
        if (null === $berth || !$this->catalogue->hasSettlement($berth)) {
            return new Refusal(Refusal::NOT_DOCKED, 'Dock at a settlement to trade.');
        }
        $commodity = $this->catalogue->commodity($commodityId);
        if (null === $commodity) {
            return new Refusal(Refusal::UNKNOWN_COMMODITY, \sprintf('Unknown commodity %s.', $commodityId));
        }
        $quote = $this->quote($berth, $side, $commodity->id, $quantity);
        if ($quote instanceof Refusal) {
            return $quote;
        }
        $units = (int) $quantity;
        $held = $state->hold[$commodity->id] ?? 0;

        if (TradeSide::Buy === $side) {
            if ($quote->totalMinor > $state->purseMinor) {
                return new Refusal(Refusal::INSUFFICIENT_FUNDS, \sprintf('Not enough silver: %s needed.', $this->catalogue->currency->format($quote->totalMinor)));
            }
            $room = Cargo::holdSpaceUnits($this->catalogue, $state->hold, $this->catalogue->hullCapacityKg($state->activeHull) ?? 0, $commodity);
            if ($units > $room) {
                return new Refusal(Refusal::HOLD_FULL, \sprintf('The hold has room for %s.', $commodity->units($room)));
            }
            $sign = 1;
        } else {
            if ($units > $held) {
                return new Refusal(Refusal::NOT_ENOUGH_CARGO, \sprintf('The hold carries %s of %s.', $commodity->units($held), mb_strtolower($commodity->name)));
            }
            if ($state->purseMinor > EconomyCatalogue::MAX_MINOR - $quote->totalMinor) {
                return new Refusal(Refusal::PURSE_FULL, 'Make room in your purse for the sale.');
            }
            $sign = -1;
        }

        $purse = $state->purseMinor - $sign * $quote->totalMinor;
        $hold = Cargo::withUnits($state->hold, $commodity->id, $sign * $units);
        $counterparty = 'market:'.$berth;

        return new Outcome(
            $state->with(purseMinor: $purse, hold: $hold, guide: $this->guide($state, $side, $commodity->id, $units, $quote->unitPriceMinor, $berth)),
            [
                'side' => $side->value,
                'settlementId' => $berth,
                'commodityId' => $commodity->id,
                'quantity' => $units,
                'unitPriceMinor' => $quote->unitPriceMinor,
                'totalMinor' => $quote->totalMinor,
                'purseAfterMinor' => $purse,
                'heldAfter' => $hold[$commodity->id] ?? 0,
                'holdMassAfterKg' => Cargo::massKg($this->catalogue, $hold),
            ],
            [
                new LedgerLine(LedgerLine::PURSE, LedgerLine::SILVER, -$sign * $quote->totalMinor, $counterparty),
                new LedgerLine(LedgerLine::HOLD, $commodity->id, $sign * $units, $counterparty),
            ],
        );
    }

    /**
     * First-delivery guide: jars bought at the origin count until the first sale at the
     * destination with a positive margin over the origin's buy price. That margin is recorded
     * once and never paid out.
     */
    private function guide(RuleState $state, TradeSide $side, string $commodityId, int $units, int $unitPriceMinor, string $berth): GuideCounters
    {
        $guide = $state->guide;
        if ($guide->done()) {
            return new GuideCounters($guide->oilUnits, $guide->profitMinor, 0);
        }
        if (EconomyCatalogue::GUIDE_COMMODITY !== $commodityId) {
            return $guide;
        }
        if (TradeSide::Buy === $side) {
            return EconomyCatalogue::GUIDE_ORIGIN === $berth
                ? new GuideCounters($guide->oilUnits + $units, 0, $guide->storedOilUnits)
                : $guide;
        }
        $delivered = min($units, $guide->oilUnits);
        $originBuy = $this->catalogue->price(EconomyCatalogue::GUIDE_ORIGIN, EconomyCatalogue::GUIDE_COMMODITY)->buy ?? $unitPriceMinor;
        $profit = EconomyCatalogue::GUIDE_DESTINATION === $berth ? max(0, ($unitPriceMinor - $originBuy) * $delivered) : 0;

        return $profit > 0
            ? new GuideCounters(0, $profit, 0)
            : new GuideCounters($guide->oilUnits - $delivered, 0, $guide->storedOilUnits);
    }
}
