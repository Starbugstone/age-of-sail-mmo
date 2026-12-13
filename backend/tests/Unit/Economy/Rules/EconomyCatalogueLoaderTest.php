<?php

declare(strict_types=1);

namespace App\Tests\Unit\Economy\Rules;

use App\Economy\Rules\CatalogueException;
use App\Economy\Rules\EconomyCatalogue;
use App\Economy\Rules\EconomyCatalogueLoader;
use App\Economy\Rules\PricePair;
use PHPUnit\Framework\Attributes\DataProvider;
use PHPUnit\Framework\TestCase;

final class EconomyCatalogueLoaderTest extends TestCase
{
    private const FILES = [
        'economy/commodities.json',
        'economy/settlements.json',
        'economy/lab-trade.json',
        'economy/lab-shipyard.json',
        'ships/hero-merchant.json',
        'ships/lateen-coaster.json',
        'ships/three-mast-trader.json',
    ];

    private ?string $dir = null;

    protected function tearDown(): void
    {
        if (null !== $this->dir) {
            foreach (self::FILES as $file) {
                @unlink($this->dir.'/'.$file);
            }
            @rmdir($this->dir.'/economy');
            @rmdir($this->dir.'/ships');
            @rmdir($this->dir);
        }
    }

    public function testLoadsTheSharedDefinitions(): void
    {
        $catalogue = RuleFixtures::catalogue();

        self::assertSame(['grain', 'olive-oil', 'wine', 'salt', 'timber', 'fresh-fish', 'salted-fish'], array_keys($catalogue->commodities));
        self::assertSame(['velastra', 'torre-grigia'], $catalogue->settlementIds);
        self::assertSame(18, $catalogue->entrepotSlots);
        self::assertSame(30000, $catalogue->startingPurseMinor);
        self::assertSame('300.20 silver', $catalogue->currency->format(30020));
        self::assertSame('0.05 silver', $catalogue->currency->format(5));
        self::assertEquals(new PricePair(180, 160), $catalogue->price('velastra', 'olive-oil'));
        self::assertNull($catalogue->price('velastra', 'pearls'));
        self::assertNull($catalogue->price('genoa', 'grain'));
        self::assertSame(80, $catalogue->commodity('wine')?->unitMassKg);
        self::assertSame(32, $catalogue->commodity('wine')->stackLimit);
        self::assertNull($catalogue->commodity('pearls'));
        self::assertSame(['hero-merchant' => 120000, 'lateen-coaster' => 17000, 'three-mast-trader' => 65000], $catalogue->hullCapacitiesKg);
        self::assertSame(0, $catalogue->itemPrice('hero-merchant'));
        self::assertSame(35000, $catalogue->itemPrice('lateen-coaster'));
        self::assertSame(5500, $catalogue->itemPrice('sweeps'));
        self::assertNull($catalogue->itemPrice('galleon'));
        self::assertTrue($catalogue->isHull('three-mast-trader'));
        self::assertFalse($catalogue->isHull('sweeps'));
        self::assertTrue($catalogue->hasSettlement('torre-grigia'));
        self::assertFalse($catalogue->hasSettlement('genoa'));
    }

    public function testEveryPortSellsBelowItsBuyPrice(): void
    {
        $catalogue = RuleFixtures::catalogue();
        foreach ($catalogue->settlementIds as $settlementId) {
            foreach ($catalogue->commodities as $commodity) {
                $price = $catalogue->price($settlementId, $commodity->id);
                self::assertNotNull($price);
                self::assertLessThan($price->buy, $price->sell);
            }
        }
    }

    public function testNewCaptainStartsWithTheBrigAndTheStartingPurse(): void
    {
        self::assertSame([
            'purseMinor' => 30000,
            'hold' => [],
            'entrepot' => [],
            'activeHull' => 'hero-merchant',
            'ownedItems' => ['hero-merchant'],
            'guide' => ['oilUnits' => 0, 'profitMinor' => 0, 'storedOilUnits' => 0],
            'berth' => null,
        ], RuleFixtures::catalogue()->newCaptainState()->toArray());
    }

    public function testStaticConstructorReadsTheSameDirectory(): void
    {
        self::assertEquals(RuleFixtures::catalogue(), EconomyCatalogue::fromSharedData(RuleFixtures::sharedDataDir().'/'));
    }

    /** @return iterable<string, array{string, \Closure(array<string, mixed>): array<string, mixed>, string}> */
    public static function badData(): iterable
    {
        $trade = 'economy/lab-trade.json';
        $commodities = 'economy/commodities.json';
        $settlements = 'economy/settlements.json';
        $yard = 'economy/lab-shipyard.json';
        $set = static fn (array $path, mixed $value): \Closure => static function (array $data) use ($path, $value): array {
            $node = &$data;
            foreach ($path as $key) {
                self::assertIsArray($node);
                $node = &$node[$key];
            }
            $node = $value;

            return $data;
        };

        yield 'same-port profit' => [$trade, $set(['prices', 'velastra', 'grain', 'sell'], 260), 'Invalid price for grain at velastra'];
        yield 'zero price' => [$trade, $set(['prices', 'velastra', 'grain', 'sell'], 0), 'Invalid price for grain at velastra'];
        yield 'fractional price' => [$trade, $set(['prices', 'velastra', 'grain', 'buy'], 260.5), 'Invalid price for grain at velastra'];
        yield 'price above the ceiling' => [$trade, $set(['prices', 'velastra', 'grain', 'buy'], 1_000_000_000_001), 'Invalid price for grain at velastra'];
        yield 'missing price' => [$trade, $set(['prices', 'torre-grigia', 'salt'], null), 'Invalid price for salt at torre-grigia'];
        yield 'unknown priced commodity' => [$trade, $set(['prices', 'velastra', 'pearls'], ['buy' => 2, 'sell' => 1]), 'Unknown priced commodity pearls'];
        yield 'prices for an unknown settlement' => [$trade, $set(['prices', 'genoa'], []), 'Prices for unknown settlement genoa'];
        yield 'settlement without prices' => [$trade, $set(['prices'], ['velastra' => []]), 'Invalid price for grain at velastra'];
        yield 'no entrepot' => [$trade, $set(['entrepotSlots'], 0), 'Invalid entrepôt capacity'];
        yield 'entrepot too large' => [$trade, $set(['entrepotSlots'], 257), 'Invalid entrepôt capacity'];
        yield 'no starting purse' => [$trade, $set(['startingPurseMinor'], 0), 'Invalid starting purse'];
        yield 'bad currency' => [$trade, $set(['currency', 'minorPerMajor'], 0), 'Invalid currency'];
        yield 'bad commodity id' => [$commodities, $set(['commodities', 0, 'id'], 'Grain'), 'Invalid commodity id'];
        yield 'commodity id with a newline' => [$commodities, $set(['commodities', 0, 'id'], "grain\n"), 'Invalid commodity id'];
        yield 'numeric commodity id' => [$commodities, $set(['commodities', 0, 'id'], '7'), 'Invalid commodity id'];
        yield 'duplicate commodity id' => [$commodities, $set(['commodities', 1, 'id'], 'grain'), 'Duplicate commodity id grain'];
        yield 'no commodities' => [$commodities, $set(['commodities'], []), 'No commodity defined'];
        yield 'massless commodity' => [$commodities, $set(['commodities', 0, 'unitMassKg'], 0), 'Invalid commodity grain'];
        yield 'commodity too heavy' => [$commodities, $set(['commodities', 0, 'unitMassKg'], 100001), 'Invalid commodity grain'];
        yield 'stack too large' => [$commodities, $set(['commodities', 0, 'stackLimit'], 1000), 'Invalid commodity grain'];
        yield 'unnamed commodity' => [$commodities, $set(['commodities', 0, 'name'], ''), 'Invalid commodity grain'];
        yield 'settlement exports an unknown commodity' => [$settlements, $set(['settlements', 0, 'exports'], ['pearls']), 'Settlement velastra trades an unknown commodity'];
        yield 'duplicate settlement id' => [$settlements, $set(['settlements', 1, 'id'], 'velastra'), 'Duplicate settlement id velastra'];
        yield 'negative hull price' => [$yard, $set(['hulls', 'lateen-coaster'], -1), 'Invalid hull price for lateen-coaster'];
        yield 'fractional outfit price' => [$yard, $set(['outfits', 'sweeps'], 5500.5), 'Invalid outfit price for sweeps'];
        yield 'hull without a ship file' => [$yard, $set(['hulls', 'galleon'], 90000), 'Cannot read shared data file "ships/galleon.json"'];
        yield 'hull id that leaves the directory' => [$yard, $set(['hulls', '../economy/commodities'], 1), 'Invalid hull price for ../economy/commodities'];
        yield 'item that is both hull and outfit' => [$yard, $set(['outfits', 'lateen-coaster'], 1), 'A shipyard id is both a hull and an outfit'];
        yield 'no starter hull' => [$yard, $set(['hulls'], ['lateen-coaster' => 35000]), 'The starter hull hero-merchant is not in the shipyard'];
        yield 'hull without capacity' => ['ships/lateen-coaster.json', $set(['cargoCapacityKg'], 0), 'Invalid cargo capacity for lateen-coaster'];
        yield 'ship file of another hull' => ['ships/lateen-coaster.json', $set(['id'], 'hero-merchant'), 'Ship file for lateen-coaster names another hull'];
    }

    /** @param \Closure(array<string, mixed>): array<string, mixed> $change */
    #[DataProvider('badData')]
    public function testRejectsDataTheRulesCouldMishandle(string $file, \Closure $change, string $message): void
    {
        $dir = $this->copy();
        $raw = file_get_contents($dir.'/'.$file);
        self::assertIsString($raw);
        /** @var array<string, mixed> $data */
        $data = json_decode($raw, true, 64, \JSON_THROW_ON_ERROR);
        file_put_contents($dir.'/'.$file, json_encode($change($data), \JSON_THROW_ON_ERROR | \JSON_PRESERVE_ZERO_FRACTION));

        $this->expectException(CatalogueException::class);
        $this->expectExceptionMessage($message);
        (new EconomyCatalogueLoader($dir))->load();
    }

    public function testUnchangedCopyLoadsAndBrokenFilesAreRejected(): void
    {
        $dir = $this->copy();
        self::assertEquals(RuleFixtures::catalogue(), (new EconomyCatalogueLoader($dir))->load());

        file_put_contents($dir.'/economy/commodities.json', '{"commodities": [');
        try {
            (new EconomyCatalogueLoader($dir))->load();
            self::fail('Invalid JSON was accepted.');
        } catch (CatalogueException $e) {
            self::assertSame('Shared data file "economy/commodities.json" is not valid JSON', $e->getMessage());
        }

        $this->expectException(CatalogueException::class);
        $this->expectExceptionMessage('Cannot read shared data file "economy/lab-trade.json"');
        (new EconomyCatalogueLoader($dir.'/missing'))->load();
    }

    private function copy(): string
    {
        $this->dir = sys_get_temp_dir().'/aos-catalogue-'.getmypid().'-'.spl_object_id($this);
        foreach (self::FILES as $file) {
            $target = $this->dir.'/'.$file;
            if (!is_dir(\dirname($target))) {
                mkdir(\dirname($target), 0o700, true);
            }
            copy(RuleFixtures::sharedDataDir().'/'.$file, $target);
        }

        return $this->dir;
    }
}
