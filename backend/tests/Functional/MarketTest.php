<?php

declare(strict_types=1);

namespace App\Tests\Functional;

use App\Economy\LedgerAudit;
use App\Market\MarketIndex;
use App\Market\MarketRules;
use Doctrine\DBAL\Connection;
use Symfony\Component\Clock\Test\ClockSensitiveTrait;

final class MarketTest extends WebCase
{
    use ClockSensitiveTrait;
    private const VENICE = '/api/v1/markets/gn-3164603';
    private const BURANO = '/api/v1/markets/gn-3181402';
    private const BUY = ['commodity' => 'grain', 'units' => 5, 'side' => 'buy', 'total' => 930, 'epoch' => 1, 'commandId' => 'order-venice-grain-001'];

    public function testMerchantCallsAreProjectedOnceOnBothBoardsAndLockedOrders(): void
    {
        $clock = static::mockTime('2026-12-13 12:00:00 UTC');
        $this->client->loginUser($this->user('Canal Merchant'));
        $this->postJson('/api/v1/movement/join', ['sceneId' => 'sea:mediterranean', 'hullId' => 'hero-merchant']);
        $this->client->request('GET', self::VENICE);
        $start = $this->json()['board']['stock'];
        $clock->sleep(1700);
        $this->postJson('/api/v1/movement/join', ['sceneId' => 'sea:mediterranean', 'hullId' => 'hero-merchant']);
        $this->client->request('GET', self::VENICE);
        $before = $this->json()['board']['stock'];
        self::assertLessThan($start['salt'], $before['salt']);
        self::assertGreaterThan($start['grain'], $before['grain']);
        $rules = self::getContainer()->get(MarketRules::class);
        $price = $rules->quote($rules->lines('gn-3164603', 1)['salt'], $before['salt'], true, 1);
        $order = [...self::BUY, 'epoch' => 2, 'commodity' => 'salt', 'units' => 1, 'total' => $price];
        $this->postJson(self::VENICE, $order);
        self::assertResponseIsSuccessful();
        $this->postJson(self::VENICE, $order);
        self::assertSame($before['salt'] - 1, $this->json()['board']['stock']['salt']);
        $clock->sleep(100);
        $this->postJson('/api/v1/movement/join', ['sceneId' => 'sea:mediterranean', 'hullId' => 'hero-merchant']);
        $this->client->request('GET', self::VENICE);
        self::assertSame($start, $this->json()['board']['stock']);
    }

    public function testTheUnitQuoteHoldsUntilTheMarketTick(): void
    {
        $rules = self::getContainer()->get(MarketRules::class);
        $v = $rules->lines('gn-3164603', 1)['grain'];
        $b = $rules->lines('gn-3181402', 4)['grain'];
        self::assertSame([186, 186], [$rules->quote($v, $v['target'], true, 1), $rules->quote($v, $v['target'] - 5, true, 1)]);
        self::assertSame([154, 154], [$rules->quote($b, $b['target'], true, 1), $rules->quote($b, $b['target'] - 5, true, 1)]);
        self::assertSame(770, $rules->quote($b, 25, true, 5));
        self::assertSame(690, $rules->quote($b, 20, false, 5));
        self::assertSame(21, $rules->recover($b, 20, 1));
        self::assertSame(25, $rules->recover($b, 40, 200));
        self::assertNull($rules->quote($b, 1, true, 2));
        self::assertNull($rules->quote($b, 50, false, 1));
    }

    public function testBulkAndSplitOrdersShareOnePriceUntilGradualRepricing(): void
    {
        $clock = static::mockTime('2026-12-13 12:00:00 UTC');
        $this->client->loginUser($this->user('Bulk trader'));
        $this->postJson('/api/v1/movement/join', ['sceneId' => 'sea:mediterranean', 'hullId' => 'hero-merchant']);
        $order = [...self::BUY, 'units' => 70, 'total' => 70 * 186];
        $this->postJson(self::VENICE, $order);
        self::assertResponseIsSuccessful();
        $order['commandId'] = 'another-bulk-order-01';
        $this->postJson(self::VENICE, $order);
        self::assertResponseIsSuccessful();
        $this->postJson(self::VENICE, $order);
        self::assertSame(140, $this->json()['board']['hold']['grain']);
        self::assertSame(484, $this->json()['board']['stock']['grain']);
        self::assertSame(624, $this->json()['board']['lines']['grain']['priceStock']);
        $clock->sleep(1800);
        $this->postJson('/api/v1/movement/join', ['sceneId' => 'sea:mediterranean', 'hullId' => 'hero-merchant']);
        $this->client->request('GET', self::VENICE);
        self::assertSame(592, $this->json()['board']['lines']['grain']['priceStock']);
        self::assertSame(514, $this->json()['board']['stock']['grain']);
        $this->postJson(self::VENICE, [...self::BUY, 'epoch' => 2, 'commandId' => 'stale-bulk-order-01']);
        self::assertSame('price_changed', $this->errorCode());
        self::assertSame([], static::getContainer()->get(LedgerAudit::class)->checkAll());
    }

    public function testStorageMovesCargoOnceWithoutMovingPricesOrSilver(): void
    {
        static::mockTime('2026-12-13 12:00:00 UTC');
        $this->client->loginUser($this->user('Warehouse keeper'));
        $this->postJson('/api/v1/movement/join', ['sceneId' => 'sea:mediterranean', 'hullId' => 'hero-merchant']);
        $this->postJson(self::VENICE, self::BUY);
        $before = $this->json()['board'];
        $deposit = [...self::BUY, 'commandId' => 'store-venice-grain-001', 'side' => 'store', 'total' => 0];
        $this->postJson(self::BURANO, $deposit);
        self::assertSame('not_at_quay', $this->errorCode());
        $this->postJson(self::VENICE, $deposit);
        $this->postJson(self::VENICE, $deposit);
        self::assertSame(5, $this->json()['board']['entrepot']['grain']);
        self::assertSame([], $this->json()['board']['hold']);
        $this->postJson(self::VENICE, [...$deposit, 'side' => 'withdraw', 'commandId' => 'take-venice-grain-001']);
        self::assertSame($before, $this->json()['board']);
        self::assertSame([], static::getContainer()->get(LedgerAudit::class)->checkAll());
    }

    public function testOrdersAreLocalAtomicSharedAndReplayable(): void
    {
        $clock = static::mockTime('2026-12-13 12:00:00 UTC');
        /** @var Connection $db */
        $db = static::getContainer()->get('doctrine.dbal.default_connection');
        $this->postJson(self::VENICE, self::BUY);
        self::assertResponseStatusCodeSame(401);
        $user = $this->user('Market Sailor');
        $this->client->loginUser($user);
        $this->postJson(self::VENICE, self::BUY);
        self::assertSame('helm_required', $this->errorCode());
        $join = ['sceneId' => 'sea:mediterranean', 'hullId' => 'hero-merchant'];
        $this->postJson('/api/v1/movement/join', $join);
        self::assertResponseIsSuccessful();
        $this->postJson(self::BURANO, [...self::BUY, 'total' => 770]);
        self::assertSame('not_at_quay', $this->errorCode());
        foreach ([['total' => 1], ['epoch' => 2], ['side' => 'sell', 'total' => 400], ['units' => 1.25], ['units' => 20], ['x' => 0]] as $bad) {
            $this->postJson(self::VENICE, [...self::BUY, ...$bad]);
            self::assertContains($this->client->getResponse()->getStatusCode(), [409, 422]);
        }
        // Joining gave the account its first captain (docs/captains.md); refused orders commission nothing.
        self::assertSame(0, (int) $db->fetchOne('SELECT COUNT(*) FROM captain WHERE revision > 0'));
        self::assertSame(0, (int) $db->fetchOne('SELECT COUNT(*) FROM port_stock'));
        $this->postJson(self::VENICE, self::BUY);
        self::assertResponseIsSuccessful();
        $response = $this->json();
        self::assertSame(29070, $response['board']['purse']);
        self::assertSame(5, $response['board']['hold']['grain']);
        self::assertSame(619, $response['board']['stock']['grain']);
        $this->postJson(self::VENICE, self::BUY);
        self::assertEquals($response, $this->json());
        $this->postJson(self::VENICE, [...self::BUY, 'units' => 4]);
        self::assertSame('idempotency_conflict', $this->errorCode());
        self::assertSame(3, (int) $db->fetchOne('SELECT COUNT(*) FROM ledger_entry'));
        self::assertSame(2, (int) $db->fetchOne('SELECT COUNT(*) FROM action_receipt'));
        $this->client->loginUser($this->user('Merchant Two'));
        $this->postJson('/api/v1/movement/join', ['sceneId' => 'sea:mediterranean', 'hullId' => 'hero-merchant']);
        $this->client->request('GET', self::VENICE);
        self::assertSame(619, $this->json()['board']['stock']['grain']);
        self::assertSame(30000, $this->json()['board']['purse']);
        $this->client->request('GET', self::BURANO);
        self::assertSame([], $this->json()['board']['stock']);
        self::assertSame(154, $this->json()['board']['quotes']['grain']['buy']);
        $this->client->loginUser($user);
        $this->postJson('/api/v1/movement/join', $join);
        self::assertSame(2, (int) $db->fetchOne('SELECT load_permille FROM movement_actor WHERE user_id=?', [$user->getId()]));
        $sell = [...self::BUY, 'side' => 'sell', 'total' => 840, 'commandId' => 'order-venice-grain-002', 'epoch' => 2];
        $this->postJson(self::VENICE, $sell);
        self::assertResponseIsSuccessful();
        self::assertSame(29910, $this->json()['board']['purse']);
        self::assertSame(624, $this->json()['board']['stock']['grain']);
        self::assertSame(0, (int) $db->fetchOne('SELECT COUNT(*) FROM captain_cargo'));
        $this->postJson(self::VENICE, [...self::BUY, 'commandId' => 'order-venice-grain-003', 'epoch' => 2]);
        self::assertResponseIsSuccessful();
        $clock->sleep(1800);
        $this->postJson('/api/v1/movement/join', ['sceneId' => 'sea:mediterranean', 'hullId' => 'hero-merchant']);
        $this->client->request('GET', self::VENICE);
        self::assertSame(624, $this->json()['board']['stock']['grain']);
        self::assertSame(619, (int) $db->fetchOne('SELECT units FROM port_stock'));
        $this->postJson(self::VENICE, [...$sell, 'commandId' => 'order-venice-grain-004']);
        self::assertSame('helm_required', $this->errorCode());
        /** @var LedgerAudit $audit */
        $audit = static::getContainer()->get(LedgerAudit::class);
        self::assertSame([], $audit->checkAll(), 'Market receipts satisfy the ledger invariants.');
    }

    public function testBoardsListLocalGoodsAndKeepTheAveragePricePaid(): void
    {
        static::mockTime('2026-12-13 12:00:00 UTC');
        /** @var Connection $db */
        $db = static::getContainer()->get('doctrine.dbal.default_connection');
        $user = $this->user('Glass Factor');
        $this->client->loginUser($user);
        $this->postJson('/api/v1/movement/join', ['sceneId' => 'sea:mediterranean', 'hullId' => 'hero-merchant']);
        $this->client->request('GET', self::VENICE);
        $board = $this->json()['board'];
        self::assertArrayHasKey('glass', $board['lines']);
        self::assertArrayNotHasKey('spices', $board['lines']);
        self::assertSame(['hold' => [], 'entrepot' => []], $board['cost']);
        self::assertSame([], $board['news']);
        self::assertGreaterThan(1, $board['index']['goods']['spices']['ports']);

        $this->postJson(self::VENICE, self::BUY);
        self::assertSame(930, $this->json()['board']['cost']['hold']['grain']);
        $this->postJson(self::VENICE, [...self::BUY, 'commandId' => 'order-venice-grain-two']);
        $board = $this->json()['board'];
        self::assertSame(1860, $board['cost']['hold']['grain']);
        $rules = static::getContainer()->get(MarketRules::class);
        $total = $rules->quote($board['lines']['grain'], $board['stock']['grain'], false, 4);
        $this->postJson(self::VENICE, [...self::BUY, 'side' => 'sell', 'units' => 4, 'total' => $total, 'commandId' => 'order-venice-grain-sell']);
        self::assertSame(1116, $this->json()['board']['cost']['hold']['grain'], 'A sale takes out its share of the cost.');
        $this->postJson(self::VENICE, [...self::BUY, 'side' => 'store', 'units' => 3, 'total' => 0, 'commandId' => 'store-venice-grain-two']);
        self::assertSame(['hold' => ['grain' => 558], 'entrepot' => ['grain' => 558]], $this->json()['board']['cost']);

        $this->postJson(self::VENICE, [...self::BUY, 'commodity' => 'spices', 'units' => 1, 'total' => 3000, 'commandId' => 'order-venice-spices']);
        self::assertResponseStatusCodeSame(409);
        self::assertSame('not_traded', $this->errorCode());
        self::assertSame([], static::getContainer()->get(LedgerAudit::class)->checkAll());

        // Cargo from before costs were kept reads as unknown and can still be stored where it is not traded.
        $captain = (int) $db->fetchOne('SELECT id FROM captain WHERE user_id = ?', [$user->getId()]);
        $db->insert('captain_cargo', ['captain_id' => $captain, 'store' => 'hold', 'commodity_id' => 'silk', 'units' => 2]);
        $this->postJson(self::VENICE, [...self::BUY, 'commodity' => 'silk', 'side' => 'store', 'units' => 1, 'total' => 0, 'commandId' => 'store-venice-silk']);
        self::assertResponseIsSuccessful();
        $cost = $this->json()['board']['cost'];
        self::assertNull($cost['hold']['silk']);
        self::assertNull($cost['entrepot']['silk']);
        $this->postJson(self::VENICE, [...self::BUY, 'commodity' => 'silk', 'side' => 'sell', 'units' => 1, 'total' => 3000, 'commandId' => 'sell-venice-silk']);
        self::assertSame('not_traded', $this->errorCode());
    }

    public function testBuyingIntoAStackWithNoRecordedCostAveragesItAsPaidZero(): void
    {
        static::mockTime('2026-12-13 12:00:00 UTC');
        /** @var Connection $db */
        $db = static::getContainer()->get('doctrine.dbal.default_connection');
        $user = $this->user('Fish Factor');
        $this->client->loginUser($user);
        $this->postJson('/api/v1/movement/join', ['sceneId' => 'sea:mediterranean', 'hullId' => 'hero-merchant']);
        // A first order commissions the captain and writes its opening ledger lines.
        $this->postJson(self::VENICE, self::BUY);
        self::assertResponseIsSuccessful();
        $captain = (int) $db->fetchOne('SELECT id FROM captain WHERE user_id = ?', [$user->getId()]);
        // Fish from before costs were kept: 6 crates aboard and 4 ashore, cost_minor NULL.
        $db->insert('captain_cargo', ['captain_id' => $captain, 'store' => 'hold', 'commodity_id' => 'fresh-fish', 'units' => 6]);
        $db->insert('captain_cargo', ['captain_id' => $captain, 'store' => 'entrepot', 'commodity_id' => 'fresh-fish', 'units' => 4]);
        $ledger = $db->fetchAllAssociative('SELECT * FROM ledger_entry WHERE captain_id = ? ORDER BY id', [$captain]);
        $this->client->request('GET', self::VENICE);
        $board = $this->json()['board'];
        self::assertNull($board['cost']['hold']['fresh-fish'], 'Reading the board leaves the cost unrecorded.');
        self::assertNull($db->fetchOne("SELECT cost_minor FROM captain_cargo WHERE captain_id = ? AND store = 'hold' AND commodity_id = 'fresh-fish'", [$captain]));

        $rules = static::getContainer()->get(MarketRules::class);
        $total = $rules->quote($board['lines']['fresh-fish'], $board['stock']['fresh-fish'], true, 2);
        self::assertNotNull($total);
        $fish = [...self::BUY, 'commodity' => 'fresh-fish', 'units' => 2, 'total' => $total, 'commandId' => 'order-venice-fish-buy'];
        $this->postJson(self::VENICE, $fish);
        self::assertResponseIsSuccessful();
        $board = $this->json()['board'];
        self::assertSame(8, $board['hold']['fresh-fish']);
        self::assertSame($total, $board['cost']['hold']['fresh-fish'], '6 unrecorded crates count as paid 0: the 8 cost what the 2 did.');
        self::assertNull($board['cost']['entrepot']['fresh-fish'], 'The untouched entrepôt stack stays unrecorded.');
        self::assertSame($total, (int) $db->fetchOne("SELECT cost_minor FROM captain_cargo WHERE captain_id = ? AND store = 'hold' AND commodity_id = 'fresh-fish'", [$captain]));
        // The same order again is idempotent and does not add its cost twice.
        $this->postJson(self::VENICE, $fish);
        self::assertSame($total, $this->json()['board']['cost']['hold']['fresh-fish']);

        // Storing 4 priced crates on 4 unrecorded ones averages the entrepôt; the hold keeps the rest.
        $share = intdiv($total * 4, 8);
        $this->postJson(self::VENICE, [...$fish, 'side' => 'store', 'units' => 4, 'total' => 0, 'commandId' => 'store-venice-fish']);
        self::assertSame(['hold' => ['fresh-fish' => $total - $share, 'grain' => 930], 'entrepot' => ['fresh-fish' => $share]], $this->json()['board']['cost']);
        $board = $this->json()['board'];
        $sale = $rules->quote($board['lines']['fresh-fish'], $board['stock']['fresh-fish'], false, 1);
        $this->postJson(self::VENICE, [...$fish, 'side' => 'sell', 'units' => 1, 'total' => $sale, 'commandId' => 'sell-venice-fish']);
        self::assertSame($total - $share - intdiv($total - $share, 4), $this->json()['board']['cost']['hold']['fresh-fish']);

        // Earlier ledger lines are untouched; the cost is not part of the ledger.
        self::assertSame($ledger, array_slice($db->fetchAllAssociative('SELECT * FROM ledger_entry WHERE captain_id = ? ORDER BY id', [$captain]), 0, count($ledger)));
    }

    public function testTheMapIndexMatchesTheBrowserAndHearsNearbyShortages(): void
    {
        $clock = static::mockTime('2026-12-13 12:00:00 UTC');
        /** @var Connection $db */
        $db = static::getContainer()->get('doctrine.dbal.default_connection');
        /** @var array{averages: array<string, array{average: int, ports: int}>} $parity */
        $parity = json_decode((string) file_get_contents(static::getContainer()->getParameter('app.shared_data_dir').'/economy/market-parity.json'), true, 32, \JSON_THROW_ON_ERROR);
        self::assertEquals($parity['averages'], static::getContainer()->get(MarketIndex::class)->build()['goods']);

        // Chioggia's glass priced from a fifth of its reserve: a shortage that Venice hears about.
        $rules = static::getContainer()->get(MarketRules::class);
        $target = $rules->lines('gn-3178784', 3)['glass']['target'];
        $tick = $rules->tick($clock->now()->getTimestamp());
        $index = static::getContainer()->get(MarketIndex::class);
        $cached = $index->snapshot();
        $db->insert('port_stock', ['settlement_id' => 'gn-3178784', 'commodity_id' => 'glass', 'units' => 0, 'tick' => $tick, 'price_stock' => intdiv($target, 5)]);
        self::assertSame($cached, $index->snapshot(), 'One survey serves the whole tick.');
        $index->forget();
        self::assertSame('short', $index->snapshot()['notable'][0]['kind'], 'An admin edit drops the cached survey.');
        $this->client->loginUser($this->user('Rumour Monger'));
        $this->client->request('GET', self::VENICE);
        $board = $this->json()['board'];
        self::assertSame(['port' => 'gn-3178784', 'name' => 'Chioggia', 'commodity' => 'glass', 'kind' => 'short'], array_diff_key($board['news'][0], ['km' => 0]));
        self::assertLessThan(40, $board['news'][0]['km']);
        self::assertGreaterThan($parity['averages']['glass']['average'], $board['index']['goods']['glass']['average']);
        self::assertSame($parity['averages']['grain'], $board['index']['goods']['grain']);
    }
}
