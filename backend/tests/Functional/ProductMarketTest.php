<?php

declare(strict_types=1);

namespace App\Tests\Functional;

use App\Market\MarketBook;
use App\Market\MarketRules;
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

    public function testPriceSortingUsesOnlyObservedPorts(): void
    {
        static::mockTime('2026-12-13 12:00:00 UTC');
        $url = self::PRODUCT.'glass/survey';
        $this->client->request('GET', $url);
        self::assertResponseStatusCodeSame(401);
        $user = $this->user('Survey reader');
        $this->client->loginUser($user);
        $this->client->request('GET', $url);
        self::assertSame([], $this->json()['offers']);
        static::getContainer()->get(MarketBook::class)->observe($user->getId(), 'gn-3164603', 1797163200000);
        $this->client->request('GET', '/api/v1/markets/gn-3164603');
        self::assertResponseIsSuccessful();
        $venice = $this->json()['board']['quotes']['glass'];
        $this->client->request('GET', $url);
        self::assertResponseIsSuccessful();
        $offers = $this->json()['offers'];
        self::assertCount(1, $offers);
        $byPort = array_column($offers, null, 'port');
        self::assertCount(\count($offers), $byPort);
        self::assertSame(['port' => 'gn-3164603', ...$venice], $byPort['gn-3164603']);
        self::assertArrayNotHasKey('gn-2974733', $byPort);
        $this->client->request('GET', self::PRODUCT.'unknown/survey');
        self::assertResponseStatusCodeSame(422);
        self::assertSame('unknown_goods', $this->errorCode());
    }

    public function testTheWholePageMatchesPostedPricesAndBandsInRequestOrder(): void
    {
        $clock = static::mockTime('2026-12-13 12:28:20 UTC');
        $user = $this->user('Market reader');
        $this->client->loginUser($user);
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
            static::getContainer()->get(MarketBook::class)->observe($user->getId(), $port, (int) $clock->now()->format('Uv'));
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
            $reserved = 4 === $town['rank'] && $stock <= (int) ceil(0.4 * $line['target']);
            self::assertSame($reserved, $board['quotes']['grain']['residentsOnly'] ?? false);
            self::assertSame(['buy', 'sell', ...($reserved ? ['residentsOnly'] : []), 'stockBand', 'roomBand', 'observedAt', 'source', 'serverTimeMs'], array_keys($board['quotes']['grain']));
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
        foreach ($holder->getData() as $queries) {
            foreach ($queries as $query) {
                $sql = strtolower((string) $query['sql']);
                self::assertStringNotContainsString('for update', $sql);
                self::assertStringNotContainsString('port_stock', $sql);
                self::assertStringNotContainsString('merchant_assignment', $sql);
            }
        }
        self::assertSame($before, $this->db()->fetchAllAssociative('SELECT * FROM port_stock'));
        self::assertSame(0, (int) $this->db()->fetchOne('SELECT COUNT(*) FROM captain'));
    }

    public function testEmptyAndFullListingsQuoteTheEndsOfTheLiveCurveAndUnlistedPortsAreOmitted(): void
    {
        $clock = static::mockTime('2026-12-13 12:00:00 UTC');
        $user = $this->user('Glass trader');
        $this->client->loginUser($user);
        /** @var MarketRules $rules */
        $rules = static::getContainer()->get(MarketRules::class);
        $tick = $rules->tick($clock->now()->getTimestamp());
        $expected = [];
        // An empty village line posts the top of its curve and a full major-port line the bottom.
        // The reserve override below keeps the line's own swing: a village's 45% at Burano.
        $prices = ['gn-3181402' => [155, 135], 'gn-3164603' => [71, 60]];
        foreach (['gn-3181402' => 0, 'gn-3164603' => 20] as $port => $stock) {
            $this->db()->insert('port_stock', [
                'settlement_id' => $port, 'commodity_id' => 'glass', 'units' => $stock, 'tick' => $tick,
                'price_stock' => 10, 'reserve_units' => 10, 'base_minor' => 100,
            ]);
            $ms = (int) $clock->now()->format('Uv');
            static::getContainer()->get(MarketBook::class)->observe($user->getId(), $port, $ms);
            $expected[] = ['port' => $port, 'buy' => $prices[$port][0], 'sell' => $prices[$port][1], 'stockBand' => 0 === $stock ? 'scarce' : 'plenty', 'roomBand' => 0 === $stock ? 'plenty' : 'scarce', 'observedAt' => $ms, 'source' => 'docked', 'serverTimeMs' => $ms];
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
        $this->client->request('GET', '/api/v1/markets/gn-3164603');
        self::assertSame(624 + $market->listings('gn-3164603', 1)['grain']['merchant'], $this->json()['board']['stock']['grain']);
        self::assertArrayHasKey('lines', $this->json()['board']);
        $this->client->request('GET', '/api/v1/markets/gn-3181402');
        $remote = $this->json()['board'];
        self::assertSame([], $remote['stock']);
        self::assertArrayNotHasKey('lines', $remote);
        self::assertSame([], $remote['quotes']);
        $clock->sleep(1800);
        $this->client->request('GET', '/api/v1/markets/gn-3164603');
        self::assertSame([], $this->json()['board']['stock']);
        self::assertSame([], $this->json()['board']['quotes']);
        self::assertSame(0, (int) $this->db()->fetchOne('SELECT COUNT(*) FROM port_stock'));
    }

    public function testHoveToAtUnobservedQuayReturnsLiveQuoteOnProductAndSurvey(): void
    {
        $clock = static::mockTime('2026-12-13 12:00:00 UTC');
        $this->client->loginUser($this->user('Hove-to surveyor'));
        $this->postJson('/api/v1/movement/join', ['sceneId' => 'sea:mediterranean', 'hullId' => 'hero-merchant']);
        self::assertResponseIsSuccessful();
        // Captain is hove-to at Venice (gn-3164603) without walking ashore or having book entries.
        $this->client->request('GET', self::PRODUCT.'grain?ports=gn-3164603,gn-3181402');
        self::assertResponseIsSuccessful();
        $offers = $this->json()['offers'];
        self::assertCount(1, $offers);
        self::assertSame('gn-3164603', $offers[0]['port']);
        self::assertSame('docked', $offers[0]['source']);

        $this->client->request('GET', self::PRODUCT.'grain/survey');
        self::assertResponseIsSuccessful();
        self::assertSame($offers, $this->json()['offers']);

        // After the helm lease expires, the unobserved quay is no longer live.
        $clock->sleep(1800);
        $this->client->request('GET', self::PRODUCT.'grain?ports=gn-3164603');
        self::assertSame([], $this->json()['offers']);
        $this->client->request('GET', self::PRODUCT.'grain/survey');
        self::assertSame([], $this->json()['offers']);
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
