<?php

declare(strict_types=1);

namespace App\Economy\Rules;

use Symfony\Component\DependencyInjection\Attribute\Autoconfigure;

/**
 * The validated shared economy definitions the rules read: commodities, settlements, fixed lab
 * prices, entrepôt size, hull capacities and shipyard prices. Built by EconomyCatalogueLoader.
 */
#[Autoconfigure(constructor: 'fromSharedData')]
final readonly class EconomyCatalogue
{
    /** Above this a purse, price or total is refused (the browser rules lose integer precision in sums). */
    public const MAX_MINOR = 1_000_000_000_000;
    public const MAX_TRADE_UNITS = 10_000;
    public const STARTER_HULL = 'hero-merchant';
    public const GUIDE_COMMODITY = 'olive-oil';
    public const GUIDE_ORIGIN = 'velastra';
    public const GUIDE_DESTINATION = 'torre-grigia';

    /**
     * @param array<string, Commodity>                $commodities      by id, in file order
     * @param list<string>                            $settlementIds
     * @param array<string, array<string, PricePair>> $prices           settlement id => commodity id => pair
     * @param array<string, int>                      $hullCapacitiesKg hull id => cargo capacity
     * @param array<string, int>                      $hullPrices       hull id => minor units
     * @param array<string, int>                      $outfitPrices     outfit id => minor units
     */
    public function __construct(
        public Currency $currency,
        public int $entrepotSlots,
        public int $startingPurseMinor,
        public array $commodities,
        public array $settlementIds,
        public array $prices,
        public array $hullCapacitiesKg,
        public array $hullPrices,
        public array $outfitPrices,
    ) {
    }

    public static function fromSharedData(string $sharedDataDir): self
    {
        return (new EconomyCatalogueLoader($sharedDataDir))->load();
    }

    public function commodity(string $id): ?Commodity
    {
        return $this->commodities[$id] ?? null;
    }

    public function hasSettlement(string $id): bool
    {
        return \in_array($id, $this->settlementIds, true);
    }

    public function price(string $settlementId, string $commodityId): ?PricePair
    {
        return $this->prices[$settlementId][$commodityId] ?? null;
    }

    public function isHull(string $itemId): bool
    {
        return isset($this->hullCapacitiesKg[$itemId]);
    }

    public function hullCapacityKg(string $hullId): ?int
    {
        return $this->hullCapacitiesKg[$hullId] ?? null;
    }

    /** Shipyard price of a hull or an outfit, or null for an unknown item. */
    public function itemPrice(string $itemId): ?int
    {
        return $this->hullPrices[$itemId] ?? $this->outfitPrices[$itemId] ?? null;
    }

    /** The state every new captain starts from, undocked. */
    public function newCaptainState(): RuleState
    {
        return new RuleState($this->startingPurseMinor, [], [], self::STARTER_HULL, [self::STARTER_HULL], new GuideCounters(), null);
    }
}
