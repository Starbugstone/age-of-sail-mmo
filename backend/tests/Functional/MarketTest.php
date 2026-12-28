<?php

declare(strict_types=1);

namespace App\Tests\Functional;

use App\Captain\CaptainStore;
use App\Economy\LedgerAudit;
use App\Market\CostBasis;
use App\Market\MarketIndex;
use App\Market\MarketRules;
use App\Market\MarketService;
use App\Market\PortMarket;
use DAMA\DoctrineTestBundle\PHPUnit\SkipDatabaseRollback;
use Doctrine\DBAL\Connection;
use Doctrine\DBAL\DriverManager;
use Symfony\Bridge\Doctrine\Middleware\Debug\DebugDataHolder;
use Symfony\Component\Clock\Test\ClockSensitiveTrait;

final class MarketTest extends WebCase
{
    use ClockSensitiveTrait;
    private const VENICE = '/api/v1/markets/gn-3164603';
    private const BURANO = '/api/v1/markets/gn-3181402';
    /** Five sacks at Venice's balanced stock cost 9.30 silver; the limit leaves room for merchant calls to move it. */
    private const BUY = ['commodity' => 'grain', 'units' => 5, 'side' => 'buy', 'maxTotal' => 990, 'epoch' => 1, 'commandId' => 'order-venice-grain-001'];
    private const STORE = ['commodity' => 'grain', 'units' => 5, 'side' => 'store', 'epoch' => 1, 'commandId' => 'store-venice-grain-001'];

    private function rules(): MarketRules
    {
        return static::getContainer()->get(MarketRules::class);
    }

    /** @return array<string, mixed> */
    private function board(string $port = self::VENICE): array
    {
        $this->client->request('GET', $port);

        return $this->json()['board'];
    }

    /**
     * The limit the game sends for a quote read from this board.
     *
     * @param array<string, mixed> $board
     */
    private function limit(array $board, string $good, bool $buy, int $units): int
    {
        $total = $this->rules()->quote($board['lines'][$good], $board['stock'][$good], $buy, $units);
        self::assertNotNull($total);

        return $this->rules()->limit($total, $buy);
    }

    /** Merchant units on a Venice line at the mocked time. */
    private function merchant(string $good): int
    {
        return static::getContainer()->get(PortMarket::class)->listings('gn-3164603', 1)[$good]['merchant'];
    }

    public function testVillageKeepsFoodForResidentsAcrossBuyersButAcceptsRelief(): void
    {
        static::mockTime('2026-12-13 12:00:00 UTC');
        $town = static::getContainer()->get(\App\World\WorldMap::class)->settlement('gn-3181402');
        self::assertNotNull($town);
        $buyers = [$this->user('Village trader'), $this->user('Second trader')];
        foreach ($buyers as $user) {
            $this->client->loginUser($user);
            $this->postJson('/api/v1/movement/join', ['sceneId' => 'sea:mediterranean', 'hullId' => 'hero-merchant']);
            $this->db()->executeStatement("UPDATE movement_actor SET plan = JSON_SET(plan, '$.start.x', CAST(? AS DOUBLE), '$.start.z', CAST(? AS DOUBLE), '$.legs', JSON_ARRAY()) WHERE user_id = ?", [$town['quay']['x'], $town['quay']['z'], $user->getId()]);
        }
        $board = $this->board(self::BURANO);
        $grain = $board['lines']['grain'];
        $reserve = (int) ceil(0.4 * $grain['target']);
        self::assertSame($reserve, $grain['residentReserve']);
        $units = $board['stock']['grain'] - $reserve;
        self::assertGreaterThan(0, $units);
        $buy = [...self::BUY, 'units' => $units, 'maxTotal' => $this->limit($board, 'grain', true, $units)];
        $this->postJson(self::BURANO, $buy);
        self::assertResponseIsSuccessful();
        $receipt = $this->json()['receipt'];
        $this->postJson(self::BURANO, $buy);
        self::assertSame($receipt, $this->json()['receipt']);
        $this->client->loginUser($buyers[0]);
        $this->postJson(self::BURANO, [...self::BUY, 'units' => 1]);
        self::assertSame('price_changed', $this->errorCode());
        self::assertSame(0, $this->json()['error']['available']);
        self::assertSame($reserve, $this->board(self::BURANO)['stock']['grain']);
        $this->client->loginUser($buyers[1]);
        $this->postJson(self::BURANO, ['side' => 'sell', 'epoch' => 1, 'commodity' => 'grain', 'units' => 1, 'minTotal' => 1, 'commandId' => 'return-one-sack-01']);
        self::assertResponseIsSuccessful();
        self::assertSame($reserve + 1, $this->board(self::BURANO)['stock']['grain']);
    }

    public function testAmmunitionCanBeBoughtAndStoredAtTheQuayWithoutDuplicateCharges(): void
    {
        static::mockTime('2026-12-13 12:00:00 UTC');
        $this->client->loginUser($this->user('Arsenal factor'));
        $this->postJson('/api/v1/movement/join', ['sceneId' => 'sea:mediterranean', 'hullId' => 'hero-merchant']);
        foreach (['powder', 'shot'] as $good) {
            $before = $this->board();
            $order = [...self::BUY, 'commodity' => $good, 'units' => 2, 'commandId' => 'buy-venice-ammo-'.$good, 'maxTotal' => $this->limit($before, $good, true, 2)];
            $this->postJson(self::VENICE, $order);
            self::assertResponseIsSuccessful();
            $paid = $this->json()['receipt']['total'];
            $this->postJson(self::VENICE, $order);
            $after = $this->board();
            self::assertSame($before['stock'][$good] - 2, $after['stock'][$good]);
            self::assertSame(2, $after['hold'][$good]);
            self::assertSame($before['purse'] - $paid, $after['purse']);
            $this->postJson(self::VENICE, [...self::STORE, 'units' => 1, 'commodity' => $good, 'commandId' => 'store-venice-ammo-'.$good]);
            self::assertResponseIsSuccessful();
            self::assertSame(1, $this->board()['entrepot'][$good]);
        }
    }

    public function testMerchantCallsAreRealStockProjectedOnceOnBoardsAndLockedOrders(): void
    {
        $clock = static::mockTime('2026-12-13 12:00:00 UTC');
        $this->client->loginUser($this->user('Canal Merchant'));
        $this->postJson('/api/v1/movement/join', ['sceneId' => 'sea:mediterranean', 'hullId' => 'hero-merchant']);
        $board = $this->board();
        $rules = $this->rules();
        $salt = $board['lines']['salt'];
        // No trade has touched Venice: each line is its target plus the current merchant projection.
        foreach (['salt', 'grain', 'timber'] as $good) {
            self::assertSame($board['lines'][$good]['target'] + $this->merchant($good), $board['stock'][$good], $good);
        }
        $start = $board['stock'];
        $clock->sleep(1700);
        $this->postJson('/api/v1/movement/join', ['sceneId' => 'sea:mediterranean', 'hullId' => 'hero-merchant']);
        $board = $this->board();
        $before = $board['stock'];
        self::assertNotSame($start, $before, 'Merchants called in the meantime.');
        self::assertArrayNotHasKey('lots', $board);
        // The calls are stock like any other: the next unit is priced on the stock they left.
        $m = $this->merchant('salt');
        self::assertSame($salt['target'] + $m, $before['salt']);
        $order = [...self::BUY, 'epoch' => 2, 'commodity' => 'salt', 'units' => 1, 'maxTotal' => $this->limit($board, 'salt', true, 1)];
        $this->postJson(self::VENICE, $order);
        self::assertSame($rules->quote($salt, $before['salt'], true, 1), $this->json()['receipt']['total']);
        $this->postJson(self::VENICE, $order);
        self::assertSame($before['salt'] - 1, $this->json()['board']['stock']['salt']);
        // Across the half-hour the sack stays bought, recovery restores it and the merchant units are
        // those of the new moment, counted once: the stored row remembers the ones it already held.
        $clock->sleep(100);
        $this->postJson('/api/v1/movement/join', ['sceneId' => 'sea:mediterranean', 'hullId' => 'hero-merchant']);
        $this->client->request('GET', self::VENICE);
        $after = $this->json()['board']['stock'];
        self::assertSame($salt['target'] + $this->merchant('salt'), $after['salt']);
        self::assertSame($m, (int) $this->db()->fetchOne("SELECT merchant_flow FROM port_stock WHERE commodity_id = 'salt'"));
        foreach (['grain', 'timber'] as $good) {
            self::assertSame($board['lines'][$good]['target'] + $this->merchant($good), $after[$good], $good);
        }
    }

    public function testBulkOrdersPayAlongTheCurveAndThePriceFollowsTheStock(): void
    {
        $clock = static::mockTime('2026-12-13 12:00:00 UTC');
        $rules = $this->rules();
        $this->client->loginUser($this->user('Bulk trader'));
        $this->postJson('/api/v1/movement/join', ['sceneId' => 'sea:mediterranean', 'hullId' => 'hero-merchant']);
        $board = $this->board();
        $grain = $board['lines']['grain'];
        // Venice's 169 grain calls a day raise its recovery from 32 to 48 sacks a half-hour.
        self::assertSame(['target' => 624, 'value' => 177, 'flow' => 48, 'swing' => 9, 'substituteBp' => 10000, 'observedAt' => 1797163200000, 'source' => 'docked', 'serverTimeMs' => 1797163200000], $grain);
        $s = $board['stock']['grain'];
        $first = (int) $rules->quote($grain, $s, true, 70);
        self::assertGreaterThan(70 * $rules->unit($grain, $s, true), $first, 'Seventy sacks pay more than seventy at the posted price.');
        $order = [...self::BUY, 'units' => 70, 'maxTotal' => $rules->limit($first, true), 'commandId' => 'first-bulk-order-01'];
        $this->postJson(self::VENICE, $order);
        self::assertSame($first, $this->json()['receipt']['total']);
        // The same quote again is stale by the seventy sacks just taken: beyond its exact limit, so it re-quotes.
        $second = (int) $rules->quote($grain, $s - 70, true, 70);
        $this->postJson(self::VENICE, [...$order, 'maxTotal' => $first, 'commandId' => 'stale-bulk-order-01']);
        self::assertSame('price_changed', $this->errorCode());
        self::assertSame(['units' => 70, 'total' => $second, 'maxTotal' => $rules->limit($second, true)], array_intersect_key($this->json()['error'], ['units' => 0, 'total' => 0, 'maxTotal' => 0]));
        $this->postJson(self::VENICE, [...$order, 'maxTotal' => $this->json()['error']['maxTotal'], 'commandId' => 'requoted-bulk-01']);
        self::assertSame($second, $this->json()['receipt']['total']);
        self::assertSame(140, $this->json()['board']['hold']['grain']);
        self::assertSame($s - 140, $this->json()['board']['stock']['grain']);
        self::assertSame(30000 - $first - $second, $this->json()['board']['purse']);
        // Asking for more than the quay holds is refused whole, never trimmed.
        $this->postJson(self::VENICE, [...$order, 'units' => $s - 139, 'maxTotal' => 10 ** 8, 'commandId' => 'too-many-sacks-01']);
        self::assertSame('price_changed', $this->errorCode());
        self::assertSame($s - 140, $this->json()['error']['available']);
        // Half an hour later the town ate five sacks and 48 have come back, and the merchant units are those of the new moment.
        $then = $this->merchant('grain');
        $clock->sleep(1800);
        $this->postJson('/api/v1/movement/join', ['sceneId' => 'sea:mediterranean', 'hullId' => 'hero-merchant']);
        $board = $this->board();
        $recovered = $s - 140 - $then - 5 + 48 + $this->merchant('grain');
        self::assertSame($recovered, $board['stock']['grain']);
        self::assertSame($rules->unit($grain, $recovered, true), $rules->quote($grain, $recovered, true, 1));
        self::assertSame([], static::getContainer()->get(LedgerAudit::class)->checkAll());
    }

    public function testTwoCaptainsOnOneLineFillWithinTheLimitOrRequote(): void
    {
        static::mockTime('2026-12-13 12:00:00 UTC');
        $rules = $this->rules();
        /** @var Connection $db */
        $db = static::getContainer()->get('doctrine.dbal.default_connection');
        $join = ['sceneId' => 'sea:mediterranean', 'hullId' => 'hero-merchant'];
        $first = $this->user('First Captain');
        $second = $this->user('Second Captain');
        foreach ([$first, $second] as $user) {
            $this->client->loginUser($user);
            $this->postJson('/api/v1/movement/join', $join);
        }
        // Both read the same board and quote twenty sacks.
        $board = $this->board();
        $s = $board['stock']['grain'];
        $quote = (int) $rules->quote($board['lines']['grain'], $s, true, 20);
        $order = [...self::BUY, 'units' => 20, 'maxTotal' => $rules->limit($quote, true)];
        $this->client->loginUser($first);
        $this->postJson(self::VENICE, [...$order, 'commandId' => 'first-captain-order']);
        self::assertSame($quote, $this->json()['receipt']['total']);
        // The second order arrives after the first took twenty sacks: dearer, but within 2%, so it fills.
        $this->client->loginUser($second);
        $this->postJson(self::VENICE, [...$order, 'commandId' => 'second-captain-order']);
        $receipt = $this->json()['receipt'];
        $filled = (int) $rules->quote($board['lines']['grain'], $s - 20, true, 20);
        self::assertSame($filled, $receipt['total']);
        self::assertGreaterThan($quote, $filled);
        self::assertLessThanOrEqual($order['maxTotal'], $filled);
        self::assertSame(30000 - $filled, $this->json()['board']['purse']);
        // The first captain sweeps a hundred more; the second captain requires the exact quote.
        $board = $this->board();
        $late = [...$order, 'maxTotal' => $rules->quote($board['lines']['grain'], $board['stock']['grain'], true, 20), 'commandId' => 'second-captain-late'];
        $this->client->loginUser($first);
        $this->postJson(self::VENICE, [...self::BUY, 'units' => 100, 'maxTotal' => $this->limit($board, 'grain', true, 100), 'commandId' => 'first-captain-sweep']);
        self::assertResponseIsSuccessful();
        $this->client->loginUser($second);
        $this->postJson(self::VENICE, $late);
        self::assertSame('price_changed', $this->errorCode());
        self::assertSame(30000 - $filled, (int) $db->fetchOne('SELECT purse_minor FROM captain WHERE user_id = ?', [$second->getId()]), 'A refused order debits nothing.');
        $this->postJson(self::VENICE, [...$late, 'maxTotal' => $this->json()['error']['maxTotal']]);
        self::assertResponseIsSuccessful();
        self::assertSame($s - 160, $this->json()['board']['stock']['grain']);
        self::assertSame([], static::getContainer()->get(LedgerAudit::class)->checkAll());
    }

    public function testStorageMovesCargoOnceWithoutMovingPricesOrSilver(): void
    {
        static::mockTime('2026-12-13 12:00:00 UTC');
        $this->client->loginUser($this->user('Warehouse keeper'));
        $this->postJson('/api/v1/movement/join', ['sceneId' => 'sea:mediterranean', 'hullId' => 'hero-merchant']);
        $this->postJson(self::VENICE, self::BUY);
        $before = $this->json()['board'];
        $deposit = self::STORE;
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

    public function testMarketReportCountsOnlyFillsAndFreezesObservationAge(): void
    {
        $clock = static::mockTime('2026-12-13 12:00:00 UTC');
        $start = $clock->now()->getTimestamp();
        $user = $this->user('Reporter');
        $account = (int) $user->getId();
        $this->client->loginUser($user);
        $this->postJson('/api/v1/movement/join', ['sceneId' => 'sea:mediterranean', 'hullId' => 'hero-merchant']);
        static::getContainer()->get(\App\Market\MarketBook::class)->observe($account, 'gn-3164603', $start * 1000 - 86400000);
        $this->client->request('GET', self::VENICE);
        $this->client->request('GET', '/api/v1/markets/product/grain/survey');
        $this->postJson(self::VENICE, self::BUY);
        self::assertResponseIsSuccessful();
        $this->postJson(self::VENICE, self::BUY);
        $clock->sleep(1);
        $this->postJson(self::VENICE, ['commodity' => 'grain', 'units' => 5, 'side' => 'sell', 'minTotal' => 1, 'epoch' => 1, 'commandId' => 'report-grain-sale-01']);
        self::assertResponseIsSuccessful();
        $activity = static::getContainer()->get(\App\Market\MarketActivity::class);
        $report = $activity->report($account, $start, 45);
        self::assertSame(0.5, $report['over24hShare']);
        self::assertSame(0.5, $report['deskPerTrade']);
        self::assertSame(0.5, $report['surveyPerTrade']);
        self::assertSame(0.5, $report['lossShare']);
        self::assertLessThan(0, $report['profitMinorPerHour']);
        $activity->record($account, 'sell', 0, 100);
        $activity->record($account, 'hail');
        $later = $activity->report($account, $start, 30);
        self::assertSame(1, $later['firstProfitSeconds']);
        self::assertEquals(2, $later['hailsPerHour']);
        self::assertSame(0, $activity->report($account, $start + 2, 45)['buy']);
    }

    public function testSnapshotsAndLockedTradesReadCargoOnceInTheirOwnTransaction(): void
    {
        static::mockTime('2026-12-13 12:00:00 UTC');
        $user = $this->user('Cargo clerk');
        $this->client->loginUser($user);
        $this->postJson('/api/v1/movement/join', ['sceneId' => 'sea:mediterranean', 'hullId' => 'hero-merchant']);
        $id = (int) $user->getId();
        $store = static::getContainer()->get(CaptainStore::class);
        $market = static::getContainer()->get(MarketService::class);
        $captain = $store->activeId($id);
        self::assertNotNull($captain);
        /** @var DebugDataHolder $holder */
        $holder = static::getContainer()->get('doctrine.debug_data_holder');
        $holder->reset();
        $order = ['commodity' => 'grain', 'units' => 1, 'side' => 'buy', 'maxTotal' => 990, 'epoch' => 1];
        $receipt = $market->trade($id, $captain, 'gn-3164603', 'cargo-snapshot-001', $order);
        $sql = array_column(array_values($holder->getData())[0], 'sql');
        $reads = array_values(array_filter($sql, static fn (string $q): bool => str_contains($q, 'FROM captain_cargo')));
        self::assertCount(1, $reads);
        self::assertStringContainsString('ORDER BY store, commodity_id FOR UPDATE', $reads[0]);
        self::assertSame($receipt, $market->trade($id, $captain, 'gn-3164603', 'cargo-snapshot-001', $order));

        foreach (['hold' => 0, 'entrepot' => null] as $location => $cost) {
            $this->db()->insert('captain_cargo', ['captain_id' => $captain, 'store' => $location, 'commodity_id' => 'wine', 'units' => 2, 'cost_minor' => $cost]);
        }
        foreach (['board', 'leads'] as $method) {
            $holder->reset();
            $reply = $market->$method($id, $captain, 'gn-3164603');
            $sql = array_column(array_values($holder->getData())[0], 'sql');
            self::assertCount(1, array_filter($sql, static fn (string $q): bool => str_contains($q, 'FROM captain_cargo')));
            self::assertStringNotContainsString('SAVEPOINT', implode("\n", $sql));
            if ('board' === $method) {
                self::assertSame(0, $reply['cost']['hold']->wine);
                self::assertSame(['wine' => null], (array) $reply['cost']['entrepot']);
            }
        }
        $holder->reset();
        self::assertSame(['grain' => 1, 'wine' => 2], $store->snapshotOf($captain)?->hold);
        $sql = array_column(array_values($holder->getData())[0], 'sql');
        self::assertStringContainsString('START TRANSACTION', $sql[0]);
        self::assertStringContainsString('COMMIT', end($sql));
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
        $this->postJson(self::BURANO, self::BUY);
        self::assertSame('not_at_quay', $this->errorCode());
        $s = static::getContainer()->get(PortMarket::class)->listings('gn-3164603', 1)['grain']['stock'];
        $total = $this->quoteNow('gn-3164603', 'grain', 5);
        $sale = ['commodity' => 'grain', 'units' => 5, 'side' => 'sell', 'minTotal' => 840, 'epoch' => 1, 'commandId' => 'order-venice-grain-001'];
        foreach ([['maxTotal' => $total - 1], ['epoch' => 2], ['side' => 'sell'], ['units' => 1.25], ['units' => 20], ['x' => 0], ['total' => 930], ['minTotal' => 840], ['maxTotal' => -1], ['maxTotal' => '948']] as $bad) {
            $this->postJson(self::VENICE, [...self::BUY, ...$bad]);
            self::assertContains($this->client->getResponse()->getStatusCode(), [409, 422], json_encode($bad, \JSON_THROW_ON_ERROR));
        }
        $this->postJson(self::VENICE, [...$sale, 'maxTotal' => 840]);
        self::assertSame('invalid_order', $this->errorCode());
        $this->postJson(self::VENICE, [...self::STORE, 'maxTotal' => 0]);
        self::assertSame('invalid_order', $this->errorCode());
        // Joining gave the account its first captain (docs/captains.md); refused orders commission nothing.
        self::assertSame(0, (int) $db->fetchOne('SELECT COUNT(*) FROM captain WHERE revision > 0'));
        self::assertSame(0, (int) $db->fetchOne('SELECT COUNT(*) FROM port_stock'));
        $this->postJson(self::VENICE, self::BUY);
        self::assertResponseIsSuccessful();
        $response = $this->json();
        self::assertSame(30000 - $total, $response['board']['purse']);
        self::assertSame(5, $response['board']['hold']['grain']);
        self::assertSame($s - 5, $response['board']['stock']['grain']);
        $this->postJson(self::VENICE, self::BUY);
        self::assertEquals($response, $this->json());
        $this->postJson(self::VENICE, [...self::BUY, 'units' => 4]);
        self::assertSame('idempotency_conflict', $this->errorCode());
        self::assertSame(3, (int) $db->fetchOne('SELECT COUNT(*) FROM ledger_entry'));
        self::assertSame(2, (int) $db->fetchOne('SELECT COUNT(*) FROM action_receipt'));
        $this->client->loginUser($this->user('Merchant Two'));
        $this->postJson('/api/v1/movement/join', ['sceneId' => 'sea:mediterranean', 'hullId' => 'hero-merchant']);
        $this->client->request('GET', self::VENICE);
        self::assertSame($s - 5, $this->json()['board']['stock']['grain']);
        self::assertSame(30000, $this->json()['board']['purse']);
        $this->client->request('GET', self::BURANO);
        self::assertSame([], $this->json()['board']['stock']);
        self::assertSame([], $this->json()['board']['quotes']);
        $this->client->loginUser($user);
        $this->postJson('/api/v1/movement/join', $join);
        self::assertSame(2, (int) $db->fetchOne('SELECT load_permille FROM movement_actor WHERE user_id=?', [$user->getId()]));
        // A sale fills at the live total whenever it reaches the captain's minimum.
        $earned = (int) $this->rules()->quote($response['board']['lines']['grain'], $s - 5, false, 5);
        $sell = [...$sale, 'minTotal' => $earned - 1, 'commandId' => 'order-venice-grain-002', 'epoch' => 2];
        $this->postJson(self::VENICE, $sell);
        self::assertResponseIsSuccessful();
        self::assertSame($earned, $this->json()['receipt']['total']);
        self::assertSame($earned - 1, $this->json()['receipt']['minTotal']);
        self::assertSame(30000 - $total + $earned, $this->json()['board']['purse']);
        self::assertSame($s, $this->json()['board']['stock']['grain']);
        self::assertSame(0, (int) $db->fetchOne('SELECT COUNT(*) FROM captain_cargo'));
        $this->postJson(self::VENICE, [...self::BUY, 'commandId' => 'order-venice-grain-003', 'epoch' => 2]);
        self::assertResponseIsSuccessful();
        $clock->sleep(1800);
        $this->postJson('/api/v1/movement/join', ['sceneId' => 'sea:mediterranean', 'hullId' => 'hero-merchant']);
        $this->client->request('GET', self::VENICE);
        // Reads project without writing: recovered to the target, plus the merchant units of this moment.
        self::assertSame(624 + $this->merchant('grain'), $this->json()['board']['stock']['grain']);
        self::assertSame($s - 5, (int) $db->fetchOne("SELECT units FROM port_stock WHERE commodity_id='grain'"));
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
        self::assertArrayNotHasKey('index', $board);

        $this->postJson(self::VENICE, self::BUY);
        $first = $this->json()['receipt']['total'];
        self::assertSame($first, $this->json()['board']['cost']['hold']['grain']);
        $this->postJson(self::VENICE, [...self::BUY, 'commandId' => 'order-venice-grain-two']);
        $board = $this->json()['board'];
        $paid = $first + $this->json()['receipt']['total'];
        self::assertSame($paid, $board['cost']['hold']['grain']);
        $sale = ['commodity' => 'grain', 'side' => 'sell', 'units' => 4, 'minTotal' => $this->limit($board, 'grain', false, 4), 'epoch' => 1, 'commandId' => 'order-venice-grain-sell'];
        $this->postJson(self::VENICE, $sale);
        $after = (int) CostBasis::after($paid, 10, -4);
        self::assertSame($after, $this->json()['board']['cost']['hold']['grain'], 'A sale takes out its share of the cost.');
        $this->postJson(self::VENICE, [...self::STORE, 'units' => 3, 'commandId' => 'store-venice-grain-two']);
        $moved = (int) CostBasis::share($after, 6, 3);
        self::assertSame(['hold' => ['grain' => $after - $moved], 'entrepot' => ['grain' => $moved]], $this->json()['board']['cost']);

        $this->postJson(self::VENICE, [...self::BUY, 'commodity' => 'spices', 'units' => 1, 'maxTotal' => 3000, 'commandId' => 'order-venice-spices']);
        self::assertResponseStatusCodeSame(409);
        self::assertSame('not_traded', $this->errorCode());
        self::assertSame([], static::getContainer()->get(LedgerAudit::class)->checkAll());

        // Cargo from before costs were kept reads as unknown and can still be stored where it is not traded.
        $captain = (int) $db->fetchOne('SELECT id FROM captain WHERE user_id = ?', [$user->getId()]);
        $db->insert('captain_cargo', ['captain_id' => $captain, 'store' => 'hold', 'commodity_id' => 'silk', 'units' => 2]);
        $this->postJson(self::VENICE, [...self::STORE, 'commodity' => 'silk', 'units' => 1, 'commandId' => 'store-venice-silk']);
        self::assertResponseIsSuccessful();
        $cost = $this->json()['board']['cost'];
        self::assertNull($cost['hold']['silk']);
        self::assertNull($cost['entrepot']['silk']);
        $this->postJson(self::VENICE, [...$sale, 'commodity' => 'silk', 'units' => 1, 'minTotal' => 3000, 'commandId' => 'sell-venice-silk']);
        self::assertSame('not_traded', $this->errorCode());
    }

    #[SkipDatabaseRollback]
    public function testAnOrderThatWaitedForAnotherTabKeepsWhatThatTabPaid(): void
    {
        static::mockTime('2026-12-13 12:00:00 UTC');
        $user = $this->user('Two Tab Factor');
        $db = $this->db();
        try {
            $this->client->loginUser($user);
            $this->postJson('/api/v1/movement/join', ['sceneId' => 'sea:mediterranean', 'hullId' => 'hero-merchant']);
            $this->postJson(self::VENICE, self::BUY);
            self::assertResponseIsSuccessful();
            $first = $this->json()['receipt']['total'];
            $db = $this->db();
            $captain = (int) $db->fetchOne('SELECT id FROM captain WHERE user_id = ?', [$user->getId()]);
            $other = DriverManager::getConnection($db->getParams());
            // This order has read its captain when the other tab's purchase commits.
            $db->beginTransaction();
            self::assertSame($captain, static::getContainer()->get(CaptainStore::class)->activeId((int) $user->getId()));
            $other->executeStatement("UPDATE captain_cargo SET units = units + 2, cost_minor = cost_minor + 400 WHERE captain_id = ? AND commodity_id = 'grain'", [$captain]);
            $receipt = static::getContainer()->get(MarketService::class)->trade((int) $user->getId(), $captain, 'gn-3164603', 'order-venice-grain-wait', ['commodity' => 'grain', 'units' => 1, 'side' => 'buy', 'maxTotal' => 990, 'epoch' => 1]);
            $db->commit();

            self::assertSame(8, (int) $db->fetchOne("SELECT units FROM captain_cargo WHERE captain_id = ? AND store = 'hold' AND commodity_id = 'grain'", [$captain]));
            self::assertSame($first + 400 + $receipt['total'], (int) $db->fetchOne("SELECT cost_minor FROM captain_cargo WHERE captain_id = ? AND store = 'hold' AND commodity_id = 'grain'", [$captain]));
        } finally {
            while ($db->isTransactionActive()) {
                $db->rollBack();
            }
            foreach (['port_stock', 'market_stock_change', "audit_event WHERE type = 'market.activity'"] as $rows) {
                $db->executeStatement('DELETE FROM '.$rows);
            }
            $db->executeStatement('DELETE FROM user_account WHERE id = ?', [$user->getId()]);
        }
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
        $grain = $this->json()['receipt']['total'];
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
        $fish = [...self::BUY, 'commodity' => 'fresh-fish', 'units' => 2, 'maxTotal' => $total, 'commandId' => 'order-venice-fish-buy'];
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
        $this->postJson(self::VENICE, [...array_diff_key($fish, ['maxTotal' => 0]), 'side' => 'store', 'units' => 4, 'commandId' => 'store-venice-fish']);
        self::assertSame(['hold' => ['fresh-fish' => $total - $share, 'grain' => $grain], 'entrepot' => ['fresh-fish' => $share]], $this->json()['board']['cost']);
        $board = $this->json()['board'];
        $sale = $rules->quote($board['lines']['fresh-fish'], $board['stock']['fresh-fish'], false, 1);
        $this->postJson(self::VENICE, [...array_diff_key($fish, ['maxTotal' => 0]), 'side' => 'sell', 'units' => 1, 'minTotal' => $sale, 'commandId' => 'sell-venice-fish']);
        self::assertSame($sale, $this->json()['receipt']['total']);
        self::assertSame($total - $share - intdiv($total - $share, 4), $this->json()['board']['cost']['hold']['fresh-fish']);

        // Earlier ledger lines are untouched; the cost is not part of the ledger.
        self::assertSame($ledger, array_slice($db->fetchAllAssociative('SELECT * FROM ledger_entry WHERE captain_id = ? ORDER BY id', [$captain]), 0, count($ledger)));
    }

    public function testTheMapIndexMatchesTheBrowserAndHearsNearbyShortages(): void
    {
        // The browser pins the index at this moment, merchant calls included (tradeIndex.test.ts).
        $clock = static::mockTime('2026-12-15 12:00:00 UTC');
        /** @var Connection $db */
        $db = static::getContainer()->get('doctrine.dbal.default_connection');
        /** @var array{averages: array<string, array{average: int, ports: int}>} $parity */
        $parity = json_decode((string) file_get_contents(static::getContainer()->getParameter('app.shared_data_dir').'/economy/market-parity.json'), true, 32, \JSON_THROW_ON_ERROR);
        self::assertEquals($parity['averages'], static::getContainer()->get(MarketIndex::class)->build()['goods']);

        // Chioggia's glass down to a fifth of its reserve: a shortage that Venice hears about.
        $rules = static::getContainer()->get(MarketRules::class);
        $tick = $rules->tick($clock->now()->getTimestamp());
        $target = $rules->lines('gn-3178784', 3, $tick)['glass']['target'];
        $index = static::getContainer()->get(MarketIndex::class);
        $cached = $index->snapshot();
        $db->insert('port_stock', ['settlement_id' => 'gn-3178784', 'commodity_id' => 'glass', 'units' => intdiv($target, 5), 'tick' => $tick]);
        self::assertSame($cached, $index->snapshot(), 'One survey serves the whole tick.');
        $index->forget();
        self::assertSame('short', $index->snapshot()['notable'][0]['kind'], 'An admin edit drops the cached survey.');
        $this->client->loginUser($this->user('Rumour Monger'));
        $this->client->request('GET', self::VENICE);
        $board = $this->json()['board'];
        self::assertSame([], $board['news']);
        self::assertArrayNotHasKey('index', $board);
        $snapshot = $index->snapshot();
        $news = $index->news($snapshot, 'gn-3164603');
        self::assertSame(['port' => 'gn-3178784', 'name' => 'Chioggia', 'commodity' => 'glass', 'kind' => 'short'], array_diff_key($news[0], ['km' => 0]));
        self::assertLessThan(40, $news[0]['km']);
        self::assertGreaterThan($parity['averages']['glass']['average'], $snapshot['goods']['glass']['average']);
        self::assertSame($parity['averages']['grain'], $snapshot['goods']['grain']);
    }
}
