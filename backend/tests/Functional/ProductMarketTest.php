<?php

declare(strict_types=1);

namespace App\Tests\Functional;

use App\Market\MarketRules;
use Symfony\Bridge\Doctrine\Middleware\Debug\DebugDataHolder;
use Symfony\Component\Clock\Test\ClockSensitiveTrait;
use Symfony\Component\RateLimiter\RateLimiterFactoryInterface;

/** @phpstan-import-type Line from MarketRules */
final class ProductMarketTest extends WebCase
{
    use ClockSensitiveTrait;

    private const PRODUCT = '/api/v1/markets/product/';
    private const PORTS = ['gn-3181402', 'gn-3164603', 'gn-3173962', 'gn-2974733', 'gn-3176219', 'gn-3192224', 'gn-3165185', 'gn-745044'];

    public function testTheWholePageMatchesPostedPricesAndPhysicalStockInRequestOrder(): void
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
        foreach (self::PORTS as $port) {
            $this->client->request('GET', '/api/v1/markets/'.$port);
            self::assertResponseIsSuccessful();
            /** @var array{lines: array<string,Line>, stock: array<string,int>} $board */
            $board = $this->json()['board'];
            $line = $board['lines']['grain'];
            $stock = $board['stock']['grain'];
            if ('gn-3164603' === $port) {
                self::assertGreaterThan($line['target'], $stock, 'A merchant delivered grain in this tick.');
            }
            if ('gn-3181402' === $port) {
                self::assertSame(512, $line['value']);
                self::assertSame(22, $line['priceStock'] ?? null);
                self::assertNotSame(22, $stock);
            }
            $expected[] = ['port' => $port, 'buy' => $rules->unit($line, true), 'sell' => $rules->unit($line, false), 'stock' => $stock, 'room' => 2 * $line['target'] - $stock];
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

    public function testEmptyAndFullListingsKeepTheirUnitPricesAndUnlistedPortsAreOmitted(): void
    {
        $clock = static::mockTime('2026-12-13 12:00:00 UTC');
        $this->client->loginUser($this->user('Glass trader'));
        /** @var MarketRules $rules */
        $rules = static::getContainer()->get(MarketRules::class);
        $tick = $rules->tick($clock->now()->getTimestamp());
        $expected = [];
        foreach (['gn-3181402' => 0, 'gn-3164603' => 20] as $port => $stock) {
            $this->db()->insert('port_stock', [
                'settlement_id' => $port, 'commodity_id' => 'glass', 'units' => $stock, 'tick' => $tick,
                'price_stock' => 10, 'reserve_units' => 10, 'base_minor' => 100,
            ]);
            $expected[] = ['port' => $port, 'buy' => 105, 'sell' => 95, 'stock' => $stock, 'room' => 20 - $stock];
        }
        $this->client->request('GET', self::PRODUCT.'glass?ports=gn-3181402%2Cgn-2974733%2Cgn-3164603');
        self::assertResponseIsSuccessful();
        self::assertSame(['offers' => $expected], $this->json());
        $this->client->request('GET', self::PRODUCT.'glass?ports=gn-2974733');
        self::assertResponseIsSuccessful();
        self::assertSame(['offers' => []], $this->json());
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
