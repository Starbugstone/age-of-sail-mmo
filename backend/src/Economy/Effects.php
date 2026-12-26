<?php

declare(strict_types=1);

namespace App\Economy;

use App\Calling\CallingRecord;
use App\Captain\CaptainState;
use App\Company\CompanyState;

/**
 * What an accepted command changes. The constructor checks that every purse and cargo change is
 * covered by ledger lines (per account and asset the lines sum to the delta), so no command can
 * move silver or goods without a ledger row. applyTo() is the pure state transition the runner
 * then writes.
 */
final class Effects
{
    public const MAX_BALANCE = 1_000_000_000_000;
    public const MAX_UNITS = 4_294_967_295;
    public const STORES = ['hold', 'entrepot'];

    /**
     * @param array<string, array<string, int>> $cargoDeltas store ("hold"|"entrepot") => commodity id => signed units
     * @param list<ItemGrant>                   $itemsAdded
     * @param array<string, string|bool>|null   $look        validated look (LookInput) to store
     * @param array<string, scalar|null>|null   $receipt     receipt body; requires a command key. The runner adds commandId, kind, appliedAtMs and revisionAfter
     * @param list<LedgerLine>                  $ledger
     */
    public function __construct(
        public readonly int $purseDeltaMinor = 0,
        public readonly array $cargoDeltas = [],
        public readonly array $itemsAdded = [],
        public readonly ?string $activeHull = null,
        public readonly ?GuideCounters $guide = null,
        public readonly ?bool $guideEnabled = null,
        public readonly ?array $look = null,
        public readonly ?array $receipt = null,
        public readonly array $ledger = [],
        public readonly ?CompanyState $company = null,
        public readonly ?CallingRecord $calling = null,
    ) {
        $expected = [];
        if (0 !== $purseDeltaMinor) {
            $expected['purse|'.LedgerLine::SILVER] = $purseDeltaMinor;
        }
        foreach ($cargoDeltas as $store => $deltas) {
            if (!\in_array($store, self::STORES, true)) {
                throw new \InvalidArgumentException(\sprintf('Unknown cargo store "%s".', $store));
            }
            foreach ($deltas as $commodity => $delta) {
                if (0 !== $delta) {
                    $expected[$store.'|'.$commodity] = $delta;
                }
            }
        }
        $ledgered = [];
        foreach ($ledger as $line) {
            $key = $line->account.'|'.$line->asset;
            $ledgered[$key] = ($ledgered[$key] ?? 0) + $line->delta;
        }
        $ledgered = array_filter($ledgered, static fn (int $sum): bool => 0 !== $sum);
        ksort($expected);
        ksort($ledgered);
        if ($expected !== $ledgered) {
            throw new \InvalidArgumentException('Ledger lines must sum to the purse and cargo changes, per account and asset.');
        }
        if (null === $receipt && ([] !== $ledger || [] !== $itemsAdded)) {
            throw new \InvalidArgumentException('A command that moves silver, cargo or items writes a receipt.');
        }
    }

    public function isEmpty(): bool
    {
        return 0 === $this->purseDeltaMinor && [] === array_filter(array_map('array_filter', $this->cargoDeltas))
            && [] === $this->itemsAdded && null === $this->activeHull && null === $this->guide
            && null === $this->guideEnabled && null === $this->look && null === $this->receipt && null === $this->company && null === $this->calling;
    }

    /**
     * The captain after these effects. Dressing before the first trade preserves revision zero.
     *
     * @throws \DomainException when a balance leaves its bounds or an item is granted twice
     */
    public function applyTo(CaptainState $state): CaptainState
    {
        $purse = $state->purseMinor + $this->purseDeltaMinor;
        if ($purse < 0 || $purse > self::MAX_BALANCE) {
            throw new \DomainException('The purse would leave 0 to 10^12 soldi.');
        }
        $cargo = ['hold' => $state->hold, 'entrepot' => $state->entrepot];
        foreach ($this->cargoDeltas as $store => $deltas) {
            foreach ($deltas as $commodity => $delta) {
                $units = ($cargo[$store][$commodity] ?? 0) + $delta;
                if ($units < 0 || $units > self::MAX_UNITS) {
                    throw new \DomainException(\sprintf('Cargo "%s" in the %s would leave its bounds.', $commodity, $store));
                }
                if (0 === $units) {
                    unset($cargo[$store][$commodity]);
                } else {
                    $cargo[$store][$commodity] = $units;
                }
            }
            ksort($cargo[$store]);
        }
        $items = $state->items;
        foreach ($this->itemsAdded as $grant) {
            if (isset($items[$grant->itemId])) {
                throw new \DomainException(\sprintf('Item "%s" is already owned.', $grant->itemId));
            }
            $items[$grant->itemId] = $grant->pricePaidMinor;
        }
        ksort($items);
        $hull = $this->activeHull ?? $state->activeHull;
        // Revision zero reserves the free hull and purse for the first trade under the same row lock.
        $beforeGrant = 0 === $state->revision && null !== $this->look && null === $this->receipt && null === $this->activeHull;
        if (!$beforeGrant && !isset($items[$hull])) {
            throw new \DomainException(\sprintf('The active hull "%s" is not owned.', $hull));
        }
        $guide = $this->guide;
        if (null !== $guide && $guide->profitMinor > self::MAX_BALANCE) {
            throw new \DomainException('Guide profit leaves its bounds.');
        }

        $calling = $this->calling ?? $state->calling;

        return new CaptainState(
            id: $state->id,
            userId: $state->userId,
            name: $state->name,
            createdAt: $state->createdAt,
            revision: $beforeGrant ? 0 : $state->revision + 1,
            purseMinor: $purse,
            activeHull: $hull,
            look: $this->look ?? $state->look,
            guideEnabled: $this->guideEnabled ?? $state->guideEnabled,
            guideOilUnits: $guide->oilUnits ?? $state->guideOilUnits,
            guideStoredOilUnits: $guide->storedOilUnits ?? $state->guideStoredOilUnits,
            guideProfitMinor: $guide->profitMinor ?? $state->guideProfitMinor,
            items: $items,
            hold: $cargo['hold'],
            entrepot: $cargo['entrepot'],
            company: ($this->company ?? $state->company)->carrying($calling->traits),
            calling: $calling,
        );
    }
}
