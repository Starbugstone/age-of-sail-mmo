<?php

declare(strict_types=1);

namespace App\Tests\Functional;

use App\Market\MarketRules;
use App\Market\MarketService;
use App\Market\PortMarket;
use App\World\WorldMap;
use Symfony\Bridge\Doctrine\Middleware\Debug\DebugDataHolder;
use Symfony\Component\Clock\Test\ClockSensitiveTrait;
use Symfony\Component\RateLimiter\RateLimiterFactoryInterface;

final class ProductMarketTest extends WebCase
{
    use ClockSensitiveTrait;

    private const PRODUCT = '/api/v1/markets/product/';
    private const PORTS = ['gn-3181402', 'gn-3164603', 'gn-3173962', 'gn-2974733', 'gn-3176219', 'gn-3192224', 'gn-3165185', 'gn-745044'];

    public function testPriceSortingReusesTheMarketSurveyAcrossProducts(): void
    {
        static::mockTime('2026-12-13 12:00:00 UTC');
        $url = self::PRODUCT.'glass/survey';
        $this->client->request('GET', $url);
        self::assertResponseStatusCodeSame(401);
        $this->client->loginUser($this->user('Survey reader'));
        $this->client->request('GET', '/api/v1/markets/gn-3164603');
        self::assertResponseIsSuccessful();
        $venice = $this->json()['board']['quotes']['glass'];
        $this->client->request('GET', $url);
        self::assertResponseIsSuccessful();
        $offers = $this->json()['offers'];
        self::assertGreaterThan(8, \count($offers));
        $byPort = array_column($offers, null, 'port');
        self::assertCount(\count($offers), $byPort);
        self::assertSame(['port' => 'gn-3164603', ...$venice], $byPort['gn-3164603']);
        self::assertArrayNotHasKey('gn-2974733', $byPort);
        /** @var DebugDataHolder $holder */
        $holder = static::getContainer()->get('doctrine.debug_data_holder');
        $holder->reset();
        self::assertNotEmpty(static::getContainer()->get(MarketService::class)->surveyOffers('grain'));
        self::assertSame([], $holder->getData(), 'A second product reuses the survey without reading stock.');
        $this->client->request('GET', self::PRODUCT.'unknown/survey');
        self::assertResponseStatusCodeSame(422);
        self::assertSame('unknown_goods', $this->errorCode());
    }

    public function testTheWholePageMatchesPostedPricesAndBandsInRequestOrder(): void
    {
        $clock = static::mockTime('2026-12-13 12:28:20 UTC');
        $this->client->loginUser($this->user('Market reader'));
        /** @var MarketRules $rules */
        $rules = static::getContainer()->get(MarketRules::class);
        $tick = $rules->tick($clock->now()->getTimestamp());
        $db = $this->db();
        $db->insert('port_stock', [
            'settlement_id' => 'gn-3181402', 'commodity_id' => 'grain', 'units' => 11, 'tick' => $tick - 1,
            'merchant_flow' => 3, 'price_stock' => 24, 'reserve_units' => 27, 'base_minor' => 512, 'recovery_units' => 2,
        ]);
        $before = $db->fetchAllAssociative('SELECT * FROM port_stock');
        $expected = [];
        /** @var PortMarket $market */
        $market = static::getContainer()->get(PortMarket::class);
        /** @var WorldMap $world */
        $world = static::getContainer()->get(WorldMap::class);
        foreach (self::PORTS as $port) {
            $this->client->request('GET', '/api/v1/markets/'.$port);
            self::assertResponseIsSuccessful();
            $board = $this->json()['board'];
            self::assertSame([], $board['stock']);
            self::assertArrayNotHasKey('lines', $board);
            $town = $world->settlement($port);
            self::assertNotNull($town);
            $listing = $market->listings($port, $town['rank'])['grain'];
            $line = $listing['line'];
            $stock = $listing['stock'];
            // The public price is the next unit on the live curve, merchant calls included.
            self::assertSame($rules->unit($line, $stock, true), $board['quotes']['grain']['buy']);
            self::assertSame($rules->unit($line, $stock, false), $board['quotes']['grain']['sell']);
            self::assertSame(['buy', 'sell', 'stockBand', 'roomBand'], array_keys($board['quotes']['grain']));
            if ('gn-3164603' === $port) {
                self::assertNotSame(0, $listing['merchant'], 'Merchants have called at Venice in the last three hours.');
                self::assertSame($line['target'] + $listing['merchant'], $stock);
            }
            if ('gn-3181402' === $port) {
                self::assertSame(512, $line['value']);
                self::assertArrayNotHasKey('priceStock', $line);
                self::assertNotSame($rules->unit($line, 24, true), $board['quotes']['grain']['buy'], 'The old lagging price_stock is ignored.');
            }
            $expected[] = ['port' => $port, ...$board['quotes']['grain']];
        }
        $this->client->request('GET', self::PRODUCT.'grain?ports='.implode(',', self::PORTS));
        self::assertResponseIsSuccessful();
        self::assertTrue($this->client->getResponse()->headers->hasCacheControlDirective('no-store'));
        self::assertSame(['offers' => $expected], $this->json());

        /** @var DebugDataHolder $holder */
        $holder = static::getContainer()->get('doctrine.debug_data_holder');
        $stockReads = $fleetReads = 0;
        foreach ($holder->getData() as $queries) {
            foreach ($queries as $query) {
                $sql = strtolower((string) $query['sql']);
                self::assertStringNotContainsString('for update', $sql);
                self::assertStringNotContainsString('from captain', $sql);
                if (str_contains($sql, 'port_stock')) {
                    ++$stockReads;
                    self::assertStringContainsString('where', $sql);
                    self::assertEqualsCanonicalizing(['grain', ...self::PORTS], array_values((array) $query['params']));
                }
                if (str_contains($sql, 'merchant_assignment')) {
                    ++$fleetReads;
                }
            }
        }
        self::assertSame(1, $stockReads);
        self::assertSame(1, $fleetReads);
        self::assertSame($before, $this->db()->fetchAllAssociative('SELECT * FROM port_stock'));
        self::assertSame(0, (int) $this->db()->fetchOne('SELECT COUNT(*) FROM captain'));
    }

    public function testEmptyAndFullListingsQuoteTheEndsOfTheLiveCurveAndUnlistedPortsAreOmitted(): void
    {
        $clock = static::mockTime('2026-12-13 12:00:00 UTC');
        $this->client->loginUser($this->user('Glass trader'));
        /** @var MarketRules $rules */
        $rules = static::getContainer()->get(MarketRules::class);
        $tick = $rules->tick($clock->now()->getTimestamp());
        $expected = [];
        // An empty village line posts the top of its curve and a full major-port line the bottom.
        // Burano's glass line is small (10 crates), so the step cap holds its swing at 50%, not 65%.
        $prices = ['gn-3181402' => [161, 140], 'gn-3164603' => [88, 77]];
        foreach (['gn-3181402' => 0, 'gn-3164603' => 20] as $port => $stock) {
            $this->db()->insert('port_stock', [
                'settlement_id' => $port, 'commodity_id' => 'glass', 'units' => $stock, 'tick' => $tick,
                'price_stock' => 10, 'reserve_units' => 10, 'base_minor' => 100,
            ]);
            $expected[] = ['port' => $port, 'buy' => $prices[$port][0], 'sell' => $prices[$port][1], 'stockBand' => 0 === $stock ? 'scarce' : 'plenty', 'roomBand' => 0 === $stock ? 'plenty' : 'scarce'];
        }
        $this->client->request('GET', self::PRODUCT.'glass?ports=gn-3181402%2Cgn-2974733%2Cgn-3164603');
        self::assertResponseIsSuccessful();
        self::assertSame(['offers' => $expected], $this->json());
        $this->client->request('GET', self::PRODUCT.'glass?ports=gn-2974733');
        self::assertResponseIsSuccessful();
        self::assertSame(['offers' => []], $this->json());
    }

    public function testExactStockNeedsTheCorrectLiveQuayEvenBeforeTheFirstTrade(): void
    {
        $clock = static::mockTime('2026-12-13 12:00:00 UTC');
        $this->client->loginUser($this->user('Harbour reader'));
        $this->postJson('/api/v1/movement/join', ['sceneId' => 'sea:mediterranean', 'hullId' => 'hero-merchant']);
        self::assertResponseIsSuccessful();
        /** @var PortMarket $market */
        $market = static::getContainer()->get(PortMarket::class);
        /** @var MarketRules $rules */
        $rules = static::getContainer()->get(MarketRules::class);
        $this->client->request('GET', '/api/v1/markets/gn-3164603');
        self::assertSame(624 + $market->listings('gn-3164603', 1)['grain']['merchant'], $this->json()['board']['stock']['grain']);
        self::assertArrayHasKey('lines', $this->json()['board']);
        $this->client->request('GET', '/api/v1/markets/gn-3181402');
        $remote = $this->json()['board'];
        self::assertSame([], $remote['stock']);
        self::assertArrayNotHasKey('lines', $remote);
        $burano = $market->listings('gn-3181402', 4)['grain'];
        self::assertSame($rules->publicQuote($burano['line'], $burano['stock']), $remote['quotes']['grain']);
        self::assertSame(['buy', 'sell', 'stockBand', 'roomBand'], array_keys($remote['quotes']['grain']));
        $clock->sleep(1800);
        $this->client->request('GET', '/api/v1/markets/gn-3164603');
        self::assertSame([], $this->json()['board']['stock']);
        self::assertArrayHasKey('grain', $this->json()['board']['quotes']);
        self::assertSame(0, (int) $this->db()->fetchOne('SELECT COUNT(*) FROM port_stock'));
    }

    public function testAvailabilityThresholdsApplyToBothSidesOfTheMarket(): void
    {
        $rules = static::getContainer()->get(MarketRules::class);
        $line = ['target' => 100, 'swing' => 30, 'flow' => 10, 'value' => 100];
        foreach ([0 => 'scarce', 24 => 'scarce', 25 => 'low', 74 => 'low', 75 => 'plenty', 200 => 'plenty'] as $units => $band) {
            self::assertSame($band, $rules->publicQuote($line, $units)['stockBand']);
            self::assertSame($band, $rules->publicQuote($line, 200 - $units)['roomBand']);
        }
    }

    public function testOnlyAuthenticatedAccountsCanSearch(): void
    {
        $url = self::PRODUCT.'grain?ports=gn-3164603';
        $this->client->request('GET', $url);
        self::assertResponseStatusCodeSame(401);
        $this->postJson('/api/v1/auth/guest', []);
        self::assertResponseIsSuccessful();
        $this->client->request('GET', $url);
        self::assertResponseStatusCodeSame(401);
    }

    public function testTheProductPageSharesTheMarketBudget(): void
    {
        $user = $this->user('Regular customer');
        $this->client->loginUser($user);
        /** @var RateLimiterFactoryInterface $limiter */
        $limiter = static::getContainer()->get('limiter.coastal_market');
        self::assertTrue($limiter->create('user:'.$user->getId())->consume(20)->isAccepted());
        $this->client->request('GET', self::PRODUCT.'grain?ports=gn-3164603');
        self::assertResponseStatusCodeSame(429);
        self::assertSame('busy', $this->errorCode());
    }

    public function testInvalidPagesFailAsAWhole(): void
    {
        $this->client->loginUser($this->user('Price reader'));
        $url = self::PRODUCT.'grain';
        foreach (['', '?ports=', '?ports[]=gn-3164603', '?ports=gn-3164603,gn-3164603', '?ports=gn-3164603,', '?ports=gn-3164603,gn-x', '?ports='.implode(',', self::PORTS).',gn-3197538'] as $query) {
            $this->client->request('GET', $url.$query);
            self::assertResponseStatusCodeSame(422, $query);
            self::assertSame('invalid_ports', $this->errorCode());
        }
        $this->client->request('GET', $url.'?ports=gn-3164603,gn-9999999999');
        self::assertResponseStatusCodeSame(404);
        self::assertSame('port_unknown', $this->errorCode());
        $this->client->request('GET', self::PRODUCT.'unobtainium?ports=gn-3164603');
        self::assertResponseStatusCodeSame(422);
        self::assertSame('unknown_goods', $this->errorCode());
        $this->client->request('GET', $url.'?ports=gn-3164603', server: ['HTTP_X_MAESTRALE_CAPTAIN' => '999999999']);
        self::assertResponseStatusCodeSame(409);
        self::assertSame('captain_unknown', $this->errorCode());
    }
}
