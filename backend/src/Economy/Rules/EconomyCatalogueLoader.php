<?php

declare(strict_types=1);

namespace App\Economy\Rules;

/**
 * Reads the economy definitions from shared/data and repeats the checks of the browser's
 * `prepareTradeLab` (frontend/packages/trade-lab/src/data.ts) for everything the rules use.
 */
final readonly class EconomyCatalogueLoader
{
    private const ID = '/^[a-z0-9]+(?:-[a-z0-9]+)*$/D';

    public function __construct(private string $sharedDataDir)
    {
    }

    public function load(): EconomyCatalogue
    {
        $trade = $this->read('economy/lab-trade.json');
        $commodities = $this->commodities();
        $settlementIds = $this->settlementIds($commodities);
        [$hullCapacitiesKg, $hullPrices, $outfitPrices] = $this->shipyard();

        $prices = self::prices($trade['prices'] ?? null, $commodities, $settlementIds);
        foreach ([EconomyCatalogue::GUIDE_ORIGIN, EconomyCatalogue::GUIDE_DESTINATION] as $settlementId) {
            if (!isset($prices[$settlementId][EconomyCatalogue::GUIDE_COMMODITY])) {
                throw new CatalogueException(\sprintf('The delivery guide needs a price for %s at %s', EconomyCatalogue::GUIDE_COMMODITY, $settlementId));
            }
        }

        $currency = self::object($trade['currency'] ?? null, 'currency');
        $currencyId = $currency['id'] ?? null;
        if (!self::validId($currencyId)) {
            throw new CatalogueException('Invalid currency');
        }

        return new EconomyCatalogue(
            new Currency(
                $currencyId,
                self::text($currency['name'] ?? null, 'Invalid currency'),
                self::text($currency['minorName'] ?? null, 'Invalid currency'),
                self::positiveInt($currency['minorPerMajor'] ?? null, 10000, 'Invalid currency'),
            ),
            self::positiveInt($trade['entrepotSlots'] ?? null, 256, 'Invalid entrepôt capacity'),
            self::positiveInt($trade['startingPurseMinor'] ?? null, EconomyCatalogue::MAX_MINOR, 'Invalid starting purse'),
            $commodities,
            $settlementIds,
            $prices,
            $hullCapacitiesKg,
            $hullPrices,
            $outfitPrices,
        );
    }

    /** @return array<string, Commodity> */
    private function commodities(): array
    {
        $commodities = [];
        foreach (self::entries($this->read('economy/commodities.json')['commodities'] ?? null, 'commodity') as $id => $c) {
            $error = \sprintf('Invalid commodity %s', $id);
            $commodities[$id] = new Commodity(
                $id,
                self::text($c['name'] ?? null, $error),
                self::text($c['unit'] ?? null, $error),
                self::text($c['unitPlural'] ?? null, $error),
                self::positiveInt($c['unitMassKg'] ?? null, 100000, $error),
                self::positiveInt($c['stackLimit'] ?? null, 999, $error),
            );
        }

        return $commodities;
    }

    /**
     * @param array<string, Commodity> $commodities
     *
     * @return list<string>
     */
    private function settlementIds(array $commodities): array
    {
        $ids = [];
        foreach (self::entries($this->read('economy/settlements.json')['settlements'] ?? null, 'settlement') as $id => $s) {
            foreach (['exports', 'imports'] as $list) {
                foreach (self::object($s[$list] ?? null, \sprintf('%s of settlement %s', $list, $id)) as $commodityId) {
                    if (!\is_string($commodityId) || !isset($commodities[$commodityId])) {
                        throw new CatalogueException(\sprintf('Settlement %s trades an unknown commodity', $id));
                    }
                }
            }
            $ids[] = $id;
        }

        return $ids;
    }

    /**
     * @param array<string, Commodity> $commodities
     * @param list<string>             $settlementIds
     *
     * @return array<string, array<string, PricePair>>
     */
    private static function prices(mixed $raw, array $commodities, array $settlementIds): array
    {
        $tables = self::object($raw, 'prices');
        foreach (array_keys($tables) as $settlementId) {
            if (!\in_array($settlementId, $settlementIds, true)) {
                throw new CatalogueException(\sprintf('Prices for unknown settlement %s', $settlementId));
            }
        }
        $prices = [];
        foreach ($settlementIds as $settlementId) {
            if (!\array_key_exists($settlementId, $tables)) {
                throw new CatalogueException(\sprintf('No prices for %s', $settlementId));
            }
            $table = self::object($tables[$settlementId], \sprintf('prices for %s', $settlementId));
            foreach (array_keys($table) as $commodityId) {
                if (!isset($commodities[$commodityId])) {
                    throw new CatalogueException(\sprintf('Unknown priced commodity %s', $commodityId));
                }
            }
            $prices[$settlementId] = [];
            foreach (array_keys($commodities) as $commodityId) {
                $error = \sprintf('Invalid price for %s at %s', $commodityId, $settlementId);
                $pair = self::object($table[$commodityId] ?? null, $error);
                $buy = self::positiveInt($pair['buy'] ?? null, EconomyCatalogue::MAX_MINOR, $error);
                $sell = self::positiveInt($pair['sell'] ?? null, EconomyCatalogue::MAX_MINOR, $error);
                // sell < buy at every port: an immediate round trip in one port can never profit.
                if ($sell >= $buy) {
                    throw new CatalogueException($error);
                }
                $prices[$settlementId][$commodityId] = new PricePair($buy, $sell);
            }
        }

        return $prices;
    }

    /** @return array{array<string, int>, array<string, int>, array<string, int>} hull capacities, hull prices, outfit prices */
    private function shipyard(): array
    {
        $yard = $this->read('economy/lab-shipyard.json');
        $hullPrices = self::priceList($yard['hulls'] ?? null, 'hull');
        $outfitPrices = self::priceList($yard['outfits'] ?? null, 'outfit');
        if ([] !== array_intersect_key($hullPrices, $outfitPrices)) {
            throw new CatalogueException('A shipyard id is both a hull and an outfit');
        }
        if (!isset($hullPrices[EconomyCatalogue::STARTER_HULL])) {
            throw new CatalogueException(\sprintf('The starter hull %s is not in the shipyard', EconomyCatalogue::STARTER_HULL));
        }
        $capacities = [];
        foreach (array_keys($hullPrices) as $hullId) {
            $ship = $this->read(\sprintf('ships/%s.json', $hullId));
            if (($ship['id'] ?? null) !== $hullId) {
                throw new CatalogueException(\sprintf('Ship file for %s names another hull', $hullId));
            }
            $capacities[$hullId] = self::positiveInt($ship['cargoCapacityKg'] ?? null, EconomyCatalogue::MAX_MINOR, \sprintf('Invalid cargo capacity for %s', $hullId));
        }

        return [$capacities, $hullPrices, $outfitPrices];
    }

    /** @return array<string, int> */
    private static function priceList(mixed $raw, string $kind): array
    {
        $prices = [];
        foreach (self::object($raw, $kind.' prices') as $id => $price) {
            if (!self::validId($id) || !\is_int($price) || $price < 0 || $price > EconomyCatalogue::MAX_MINOR) {
                throw new CatalogueException(\sprintf('Invalid %s price for %s', $kind, $id));
            }
            $prices[$id] = $price;
        }
        if ([] === $prices) {
            throw new CatalogueException(\sprintf('No %s defined', $kind));
        }

        return $prices;
    }

    /**
     * A non-empty list of objects with unique valid ids, keyed by id.
     *
     * @return array<string, array<array-key, mixed>>
     */
    private static function entries(mixed $raw, string $kind): array
    {
        $entries = [];
        foreach (self::object($raw, $kind.' list') as $entry) {
            $id = \is_array($entry) ? ($entry['id'] ?? null) : null;
            if (!\is_array($entry) || !self::validId($id)) {
                throw new CatalogueException(\sprintf('Invalid %s id', $kind));
            }
            if (isset($entries[$id])) {
                throw new CatalogueException(\sprintf('Duplicate %s id %s', $kind, $id));
            }
            $entries[$id] = $entry;
        }
        if ([] === $entries) {
            throw new CatalogueException(\sprintf('No %s defined', $kind));
        }

        return $entries;
    }

    /**
     * Ids that PHP would turn into integer array keys ("7") are refused, so every map of the
     * catalogue has string keys.
     *
     * @phpstan-assert-if-true non-empty-string $id
     */
    private static function validId(mixed $id): bool
    {
        return \is_string($id) && 1 === preg_match(self::ID, $id) && !ctype_digit($id);
    }

    private static function positiveInt(mixed $value, int $max, string $error): int
    {
        if (!\is_int($value) || $value < 1 || $value > $max) {
            throw new CatalogueException($error);
        }

        return $value;
    }

    private static function text(mixed $value, string $error): string
    {
        if (!\is_string($value) || '' === $value) {
            throw new CatalogueException($error);
        }

        return $value;
    }

    /** @return array<array-key, mixed> */
    private static function object(mixed $value, string $what): array
    {
        if (!\is_array($value)) {
            throw new CatalogueException(\sprintf('Missing %s', $what));
        }

        return $value;
    }

    /** @return array<array-key, mixed> */
    private function read(string $relative): array
    {
        $raw = @file_get_contents(rtrim($this->sharedDataDir, '/').'/'.$relative);
        if (false === $raw) {
            throw new CatalogueException(\sprintf('Cannot read shared data file "%s"', $relative));
        }
        try {
            $data = json_decode($raw, true, 64, \JSON_THROW_ON_ERROR);
        } catch (\JsonException $e) {
            throw new CatalogueException(\sprintf('Shared data file "%s" is not valid JSON', $relative), 0, $e);
        }
        if (!\is_array($data)) {
            throw new CatalogueException(\sprintf('Shared data file "%s" is not a JSON object', $relative));
        }

        return $data;
    }
}
