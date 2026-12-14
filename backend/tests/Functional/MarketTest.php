<?php

declare(strict_types=1);

namespace App\Tests\Functional;

use App\Economy\LedgerAudit;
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
        $this->client->request('GET', self::VENICE);
        $start = $this->json()['board']['stock'];
        $clock->sleep(1700);
        $this->client->request('GET', self::VENICE);
        $before = $this->json()['board']['stock'];
        self::assertLessThan($start['salt'], $before['salt']);
        self::assertGreaterThan($start['grain'], $before['grain']);
        $this->postJson('/api/v1/movement/join', ['sceneId' => 'sea:mediterranean', 'hullId' => 'hero-merchant']);
        $rules = self::getContainer()->get(MarketRules::class);
        $price = $rules->quote($rules->lines('gn-3164603', 1)['salt'], $before['salt'], true, 1);
        $order = [...self::BUY, 'commodity' => 'salt', 'units' => 1, 'total' => $price];
        $this->postJson(self::VENICE, $order);
        self::assertResponseIsSuccessful();
        $this->postJson(self::VENICE, $order);
        self::assertSame($before['salt'] - 1, $this->json()['board']['stock']['salt']);
        $clock->sleep(100);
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
        $this->client->request('GET', self::VENICE);
        self::assertSame(592, $this->json()['board']['lines']['grain']['priceStock']);
        self::assertSame(514, $this->json()['board']['stock']['grain']);
        $this->postJson('/api/v1/movement/join', ['sceneId' => 'sea:mediterranean', 'hullId' => 'hero-merchant']);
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
        $this->client->request('GET', self::VENICE);
        self::assertSame(619, $this->json()['board']['stock']['grain']);
        self::assertSame(30000, $this->json()['board']['purse']);
        $this->client->request('GET', self::BURANO);
        self::assertSame(25, $this->json()['board']['stock']['grain']);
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
        $this->client->request('GET', self::VENICE);
        self::assertSame(624, $this->json()['board']['stock']['grain']);
        self::assertSame(619, (int) $db->fetchOne('SELECT units FROM port_stock'));
        $this->postJson(self::VENICE, [...$sell, 'commandId' => 'order-venice-grain-004']);
        self::assertSame('helm_required', $this->errorCode());
        /** @var LedgerAudit $audit */
        $audit = static::getContainer()->get(LedgerAudit::class);
        self::assertSame([], $audit->checkAll(), 'Market receipts satisfy the ledger invariants.');
    }
}
