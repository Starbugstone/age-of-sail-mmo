<?php

declare(strict_types=1);

namespace App\Economy;

use App\Captain\CaptainCatalog;
use App\Captain\CaptainState;
use App\Economy\Rules\Refusal;
use App\Economy\Rules\TradeRules;
use App\Economy\Rules\TradeSide;

/**
 * Buy or sell at the berth at the fixed lab price (TradeRules). settlementId only guards against
 * a stale screen: it must equal the berth. The optional limit is the most the captain pays on a
 * buy, the least they accept on a sale; a price outside it refuses with price_changed.
 */
final class TradeCommand implements Command
{
    public function __construct(
        public readonly string $settlementId,
        public readonly TradeSide $side,
        public readonly string $commodityId,
        public readonly int $quantity,
        public readonly ?int $limitTotalMinor = null,
    ) {
    }

    public function name(): string
    {
        return 'trade';
    }

    /** @return array<string, scalar|null> */
    public function params(): array
    {
        return ['settlementId' => $this->settlementId, 'side' => $this->side->value, 'commodityId' => $this->commodityId, 'quantity' => $this->quantity, 'limitTotalMinor' => $this->limitTotalMinor];
    }

    public function decide(CaptainState $state, ?string $berth, CaptainCatalog $catalog, int $nowMs): Rejection|Effects
    {
        if (null !== $berth && $berth !== $this->settlementId) {
            return new Rejection('wrong_port', 'You are moored somewhere else. Refresh the market.');
        }
        $before = RuleAdapter::state($state, $berth);
        $outcome = (new TradeRules($catalog->economy()))->execute($before, $this->side, $this->commodityId, $this->quantity);
        if ($outcome instanceof Refusal) {
            return RuleAdapter::rejection($outcome);
        }
        $total = (int) $outcome->receipt['totalMinor'];
        if (null !== $this->limitTotalMinor && (TradeSide::Buy === $this->side ? $total > $this->limitTotalMinor : $total < $this->limitTotalMinor)) {
            return new Rejection('price_changed', 'The price changed. Check the new total and try again.', 409, ['totalMinor' => $total]);
        }

        return RuleAdapter::effects($before, $outcome, [...$outcome->receipt, 'rulesVersion' => $catalog->rulesVersion()]);
    }
}
