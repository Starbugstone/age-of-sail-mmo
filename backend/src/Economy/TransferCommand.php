<?php

declare(strict_types=1);

namespace App\Economy;

use App\Captain\CaptainCatalog;
use App\Captain\CaptainState;
use App\Economy\Rules\CargoTransferRules;
use App\Economy\Rules\Refusal;
use App\Economy\Rules\TransferDirection;

/** Moves cargo between the hold and the entrepôt at the berth (CargoTransferRules). No silver moves. */
final class TransferCommand implements Command
{
    public function __construct(
        public readonly TransferDirection $direction,
        public readonly string $commodityId,
        public readonly int $quantity,
    ) {
    }

    public function name(): string
    {
        return 'transfer';
    }

    /** @return array<string, scalar|null> */
    public function params(): array
    {
        return ['direction' => $this->direction->value, 'commodityId' => $this->commodityId, 'quantity' => $this->quantity];
    }

    public function decide(CaptainState $state, ?string $berth, CaptainCatalog $catalog, int $nowMs): Rejection|Effects
    {
        $before = RuleAdapter::state($state, $berth);
        $outcome = (new CargoTransferRules($catalog->economy()))->transfer($before, $this->direction, $this->commodityId, $this->quantity);
        if ($outcome instanceof Refusal) {
            return RuleAdapter::rejection($outcome);
        }

        return RuleAdapter::effects($before, $outcome, $outcome->receipt);
    }
}
