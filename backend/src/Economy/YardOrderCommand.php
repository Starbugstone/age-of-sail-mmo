<?php

declare(strict_types=1);

namespace App\Economy;

use App\Captain\CaptainCatalog;
use App\Captain\CaptainState;
use App\Economy\Rules\Refusal;
use App\Economy\Rules\ShipyardRules;

/**
 * Buys an outfit or a hull at the berth, or switches to an owned hull for free (ShipyardRules).
 * The optional limit is the most the captain pays; a higher price refuses with price_changed.
 */
final class YardOrderCommand implements Command
{
    public function __construct(
        public readonly string $itemId,
        public readonly ?int $limitPriceMinor = null,
    ) {
    }

    public function name(): string
    {
        return 'yard';
    }

    /** @return array<string, scalar|null> */
    public function params(): array
    {
        return ['itemId' => $this->itemId, 'limitPriceMinor' => $this->limitPriceMinor];
    }

    public function decide(CaptainState $state, ?string $berth, CaptainCatalog $catalog, int $nowMs): Rejection|Effects
    {
        $before = RuleAdapter::state($state, $berth);
        $outcome = (new ShipyardRules($catalog->economy()))->order($before, $this->itemId);
        if ($outcome instanceof Refusal) {
            return RuleAdapter::rejection($outcome);
        }
        $price = (int) $outcome->receipt['pricePaidMinor'];
        if (null !== $this->limitPriceMinor && $price > $this->limitPriceMinor) {
            return new Rejection('price_changed', 'The price changed. Check the new price and try again.', 409, ['priceMinor' => $price]);
        }
        $receipt = $outcome->receipt;
        $receipt['itemKind'] = $receipt['kind'];
        unset($receipt['kind']);

        return RuleAdapter::effects($before, $outcome, $receipt, $price);
    }
}
