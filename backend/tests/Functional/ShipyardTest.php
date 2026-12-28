<?php

declare(strict_types=1);

namespace App\Tests\Functional;

use App\Captain\CaptainRoster;
use App\Economy\LedgerAudit;
use App\Movement\VoyageStore;
use App\Shipyard\Refits;
use Symfony\Component\Clock\Test\ClockSensitiveTrait;

final class ShipyardTest extends WebCase
{
    use ClockSensitiveTrait;

    private const VENICE = '/api/v1/markets/gn-3164603';
    private const JOIN = ['sceneId' => 'sea:mediterranean', 'hullId' => 'hero-merchant'];
    private const SWEEPS = ['commandId' => 'venice-sweeps-001', 'epoch' => 1, 'commodity' => 'sweeps', 'side' => 'refit', 'units' => 1, 'total' => 5500];
    private const CANVAS = ['commandId' => 'venice-canvas-001', 'epoch' => 1, 'commodity' => 'canvas', 'side' => 'refit', 'units' => 1, 'total' => 8500];

    public function testGunPairsChargeOnceAndCarryThroughRejoinRosterAndVoyage(): void
    {
        static::mockTime('2026-12-13 12:00:00 UTC');
        $owner = $this->user('Gun captain');
        $this->client->loginUser($owner);
        $this->dock();
        $order = [...self::SWEEPS, 'commandId' => 'armament-guns-001', 'commodity' => 'gun-6-1', 'total' => 9600];
        $this->postJson(self::VENICE, [...$order, 'total' => 6400]);
        self::assertSame('price_changed', $this->errorCode());
        $this->postJson(self::VENICE, $order);
        self::assertResponseIsSuccessful();
        $receipt = $this->json()['receipt'];
        $this->postJson(self::VENICE, $order);
        self::assertSame($receipt, $this->json()['receipt']);
        self::assertSame(20400, $this->json()['board']['purse']);
        self::assertSame(18, (int) $this->db()->fetchOne('SELECT load_permille FROM movement_actor'));
        $this->postJson(self::VENICE, [...$order, 'commandId' => 'armament-guns-002', 'commodity' => 'gun-6-2']);
        self::assertResponseIsSuccessful();
        $this->postJson(self::VENICE, [...$order, 'commandId' => 'armament-guns-003', 'commodity' => 'gun-6-3']);
        self::assertSame('gun_crew', $this->errorCode());
        $this->postJson(self::VENICE, [...$order, 'commandId' => 'armament-guns-004', 'commodity' => 'gun-4-1', 'total' => 6400]);
        self::assertSame('gun_station', $this->errorCode());
        self::assertSame(115680, self::getContainer()->get(CaptainRoster::class)->summaries($owner)[0]['capacityKg']);
        self::assertSame([30000, -9600, -9600], array_map('intval', $this->db()->fetchFirstColumn('SELECT delta FROM ledger_entry ORDER BY id')));
        self::assertSame([], self::getContainer()->get(LedgerAudit::class)->checkAll());

        $this->postJson('/api/v1/movement/join', self::JOIN);
        $actor = $this->json()['plan']['actorId'];
        $this->postJson('/api/v1/movement/sync', ['epoch' => 2]);
        self::assertSame(36, $this->json()['sea']['loadPermille']);
        self::assertSame(['gun-6-1', 'gun-6-2'], $this->json()['sea']['refits']);
        $this->moveToIonian($actor);
        $this->postJson('/api/v1/movement/voyage', ['epoch' => 2, 'commandId' => 'armed-brig-voyage', 'waypoints' => [['x' => 220600, 'z' => -56410]]]);
        self::assertResponseIsSuccessful();
        $row = self::getContainer()->get(VoyageStore::class)->find($actor);
        self::assertNotNull($row);
        self::assertSame(36, VoyageStore::course($row)?->loadPermille);
        self::assertSame(2, Refits::gunPairs($row['refits']));

        $this->client->loginUser($this->user('Vigilant observer'));
        $this->postJson('/api/v1/movement/join', self::JOIN);
        $this->moveToIonian($this->json()['plan']['actorId']);
        $this->postJson('/api/v1/movement/sync', ['epoch' => 1]);
        self::assertResponseIsSuccessful();
        $roster = array_column($this->json()['roster'], null, 'actorId');
        self::assertSame(2, $roster[$actor]['gunPairs'] ?? null);
        self::assertArrayNotHasKey('loadPermille', $roster[$actor]);
    }

    public function testGunPairsRemainVisibleWhenALeaseExpiresAtTheYard(): void
    {
        $clock = static::mockTime('2026-12-13 12:00:00 UTC');
        $this->client->loginUser($this->user('Ship at rest'));
        $this->dock();
        $this->postJson(self::VENICE, [...self::SWEEPS, 'commandId' => 'armament-yard-away', 'commodity' => 'gun-4-1', 'total' => 6400]);
        self::assertResponseIsSuccessful();
        // An idle voyage predates the fitting. Observers still see the current ship.
        $actor = (int) $this->db()->fetchOne('SELECT id FROM movement_actor');
        $clock->sleep(60);
        $this->client->loginUser($this->user('Approaching ship'));
        $this->postJson('/api/v1/movement/join', self::JOIN);
        $this->postJson('/api/v1/movement/sync', ['epoch' => 1]);
        self::assertResponseIsSuccessful();
        $roster = array_column($this->json()['roster'], null, 'actorId');
        self::assertTrue($roster[$actor]['away'] ?? false);
        self::assertSame(1, $roster[$actor]['gunPairs'] ?? null);
    }

    public function testOverloadedFittingRollsBackPurchaseAndReceipt(): void
    {
        static::mockTime('2026-12-13 12:00:00 UTC');
        $this->client->loginUser($this->user('Loaded trader'));
        $this->dock();
        $this->postJson(self::VENICE, ['commandId' => 'grain-before-guns', 'epoch' => 1, 'side' => 'buy', 'commodity' => 'grain', 'units' => 1, 'maxTotal' => 300]);
        self::assertResponseIsSuccessful();
        $before = $this->json()['board']['purse'];
        $this->db()->update('captain_cargo', ['units' => 2399], ['commodity_id' => 'grain']);
        $order = [...self::SWEEPS, 'commandId' => 'fitting-when-full', 'commodity' => 'gun-4-1', 'total' => 6400];
        $this->postJson(self::VENICE, $order);
        self::assertSame('hold_full', $this->errorCode());
        self::assertSame($before, (int) $this->db()->fetchOne('SELECT purse_minor FROM captain'));
        self::assertSame(0, (int) $this->db()->fetchOne("SELECT COUNT(*) FROM action_receipt WHERE command='refit'"));
        self::assertSame(0, (int) $this->db()->fetchOne('SELECT refits FROM movement_actor'));
        $this->db()->update('captain_cargo', ['units' => 1], ['commodity_id' => 'grain']);
        $this->postJson(self::VENICE, $order);
        self::assertResponseIsSuccessful();
        self::assertSame([], self::getContainer()->get(LedgerAudit::class)->checkAll());
    }

    public function testTheFirstRefitGrantsOnceAndChangesManualAndOfflinePlans(): void
    {
        static::mockTime('2026-12-13 12:00:00 UTC');
        $this->client->loginUser($this->user('Shipwright'));
        $this->dock();
        $this->client->request('GET', self::VENICE);
        $before = $this->json()['board'];
        self::assertSame([], $before['refits']);
        self::assertSame(30000, $before['purse']);
        $this->postJson(self::VENICE, self::SWEEPS);
        self::assertResponseIsSuccessful();
        $receipt = $this->json()['receipt'];
        self::assertSame('refit', $receipt['kind']);
        self::assertSame('sweeps', $receipt['itemId']);
        self::assertSame(2, $receipt['revisionAfter']);
        self::assertEquals([...$before, 'purse' => 24500, 'refits' => ['sweeps']], $this->json()['board']);
        $this->postJson(self::VENICE, [...self::CANVAS, 'commandId' => self::SWEEPS['commandId']]);
        self::assertSame('idempotency_conflict', $this->errorCode());
        $this->postJson(self::VENICE, [...self::SWEEPS, 'commandId' => 'second-sweeps-001']);
        self::assertSame('already_fitted', $this->errorCode());
        $this->postJson(self::VENICE, self::CANVAS);
        self::assertResponseIsSuccessful();
        $fitted = [...$before, 'purse' => 16000, 'refits' => ['sweeps', 'canvas']];
        self::assertEquals($fitted, $this->json()['board']);
        $this->postJson('/api/v1/movement/intent', ['epoch' => 1, 'seq' => 1, 'headingDeg' => 315, 'sails' => 'furled', 'rowing' => true]);
        self::assertResponseIsSuccessful();
        self::assertSame(1.44, $this->json()['plan']['legs'][0]['vt']);
        self::assertSame(3.74, $this->json()['plan']['legs'][0]['tau']);

        $this->postJson('/api/v1/movement/join', self::JOIN);
        $plan = $this->json()['plan'];
        self::assertSame(1.44, $plan['legs'][0]['vt']);
        $this->postJson('/api/v1/movement/sync', ['epoch' => 2]);
        self::assertSame($fitted['refits'], $this->json()['sea']['refits']);
        $this->moveToIonian($plan['actorId']);
        $to = ['x' => 220600, 'z' => -56410];
        $this->postJson('/api/v1/movement/voyage', ['epoch' => 2, 'commandId' => 'after-the-refit-01', 'waypoints' => [$to]]);
        self::assertResponseIsSuccessful();
        self::assertSame(3.74, $this->json()['plan']['legs'][0]['tau']);
        $row = self::getContainer()->get(VoyageStore::class)->find($plan['actorId']);
        self::assertNotNull($row);
        self::assertSame(Refits::SWEEPS | Refits::CANVAS, VoyageStore::course($row)?->refits);
        $this->postJson(self::VENICE, self::SWEEPS);
        self::assertSame($receipt, $this->json()['receipt'], 'Retry after leaving returns the first receipt.');
        $away = $this->json()['board'];
        self::assertSame([], $away['stock']);
        self::assertArrayNotHasKey('lines', $away);
        $venice = static::getContainer()->get(\App\Market\PortMarket::class)->listings('gn-3164603', 1)['grain'];
        self::assertSame(static::getContainer()->get(\App\Market\MarketRules::class)->unit($venice['line'], $venice['stock'], true), $away['quotes']['grain']['buy']);
        unset($away['quotes'], $fitted['lines']);
        self::assertEquals([...$fitted, 'stock' => []], $away);
        self::assertSame(3, (int) $this->db()->fetchOne('SELECT COUNT(*) FROM action_receipt'));
        self::assertSame([30000, -5500, -8500], array_map('intval', $this->db()->fetchFirstColumn('SELECT delta FROM ledger_entry ORDER BY id')));
        self::assertSame(0, (int) $this->db()->fetchOne('SELECT COUNT(*) FROM port_stock'));
        self::assertSame([], self::getContainer()->get(LedgerAudit::class)->checkAll());
    }

    public function testInvalidOrUndockedOrdersNeverGrantOrSpendAnything(): void
    {
        $clock = static::mockTime('2026-12-13 12:00:00 UTC');
        $this->postJson(self::VENICE, self::SWEEPS);
        self::assertResponseStatusCodeSame(401);
        $this->client->loginUser($this->user('Port visitor'));
        $this->postJson('/api/v1/movement/join', self::JOIN);
        $this->postJson(self::VENICE, self::SWEEPS);
        self::assertSame('dock_required', $this->errorCode());
        $this->postJson('/api/v1/movement/dock/gn-3164603', ['epoch' => 1]);
        self::assertResponseIsSuccessful();
        $this->postJson('/api/v1/markets/gn-3181402', self::SWEEPS);
        self::assertSame('not_at_quay', $this->errorCode());
        foreach ([['units' => 2], ['total' => '5500'], ['commodity' => 'grain'], ['refits' => 3]] as $bad) {
            $this->postJson(self::VENICE, [...self::SWEEPS, ...$bad]);
            self::assertResponseStatusCodeSame(422);
        }
        $this->postJson(self::VENICE, [...self::SWEEPS, 'total' => 1]);
        self::assertSame('price_changed', $this->errorCode());
        $clock->sleep(120);
        $this->postJson(self::VENICE, self::SWEEPS);
        self::assertSame('helm_required', $this->errorCode());
        self::assertSame(0, (int) $this->db()->fetchOne('SELECT revision FROM captain'));
        self::assertSame(0, (int) $this->db()->fetchOne('SELECT refits FROM movement_actor'));
        foreach (['captain_ship_item', 'action_receipt', 'ledger_entry'] as $table) {
            self::assertSame(0, (int) $this->db()->fetchOne('SELECT COUNT(*) FROM '.$table));
        }
    }

    public function testInsufficientFundsLeaveExistingCargoAndCostBasisIntact(): void
    {
        static::mockTime('2026-12-13 12:00:00 UTC');
        $this->client->loginUser($this->user('Spare canvas'));
        $this->dock();
        $this->postJson(self::VENICE, ['commandId' => 'grain-before-yard', 'epoch' => 1, 'side' => 'buy', 'commodity' => 'grain', 'units' => 120, 'maxTotal' => 23000]);
        self::assertResponseIsSuccessful();
        $board = $this->json()['board'];
        $grain = $this->json()['receipt']['total'];
        self::assertGreaterThan(120 * 186, $grain);
        $this->postJson(self::VENICE, self::CANVAS);
        self::assertSame('insufficient_balance', $this->errorCode());
        $this->client->request('GET', self::VENICE);
        self::assertSame($board, $this->json()['board']);
        $this->postJson(self::VENICE, self::SWEEPS);
        self::assertEquals([...$board, 'purse' => 30000 - $grain - 5500, 'refits' => ['sweeps']], $this->json()['board']);
        $audit = self::getContainer()->get(LedgerAudit::class);
        self::assertSame([], $audit->checkAll());
        $this->db()->executeStatement("UPDATE captain_ship_item SET price_paid_minor = 1 WHERE item_id = 'sweeps'");
        self::assertStringContainsString('invariant 4:', implode(' ', $audit->checkAll()));
        $this->db()->executeStatement("UPDATE ledger_entry SET counterparty = 'shipyard:other' WHERE counterparty LIKE 'shipyard:%'");
        self::assertStringContainsString('invariant 5:', implode(' ', $audit->checkAll()));
    }

    public function testRefitsFollowThePinnedCaptainOnly(): void
    {
        static::mockTime('2026-12-13 12:00:00 UTC');
        $owner = $this->user('Two masters');
        $roster = self::getContainer()->get(CaptainRoster::class);
        $first = $roster->commission($owner, 'First master', 'gn-3164603');
        $this->depositFixture($owner, $first);
        $second = $roster->commission($owner, 'Second master', 'gn-3164603');
        $pin = ['HTTP_X_MAESTRALE_CAPTAIN' => (string) $first];
        $otherPin = ['HTTP_X_MAESTRALE_CAPTAIN' => (string) $second];
        $this->client->loginUser($owner);
        $this->dock($pin);
        $this->postJson(self::VENICE, self::SWEEPS, $pin);
        self::assertResponseIsSuccessful();
        self::assertSame(24500, $this->json()['board']['purse']);
        $this->client->request('GET', self::VENICE);
        self::assertSame(30000, $this->json()['board']['purse']);
        self::assertSame([], $this->json()['board']['refits']);
        $this->dock($otherPin);
        $this->postJson('/api/v1/bank/withdraw', ['commandId' => 'withdraw-for-canvas', 'epoch' => 1, 'amountMinor' => 30000], $otherPin);
        self::assertResponseIsSuccessful();
        // Even the command id belongs to the captain, so a sibling can use it for another item.
        $this->postJson(self::VENICE, [...self::CANVAS, 'commandId' => self::SWEEPS['commandId']], $otherPin);
        self::assertResponseIsSuccessful();
        self::assertSame(51500, $this->json()['board']['purse']);
        self::assertSame(['canvas'], $this->json()['board']['refits']);
        $this->client->request('GET', self::VENICE, [], [], $pin);
        self::assertSame(24500, $this->json()['board']['purse']);
        self::assertSame(['sweeps'], $this->json()['board']['refits']);
        foreach ([$first => Refits::SWEEPS, $second => Refits::CANVAS] as $captain => $flags) {
            $items = $this->db()->fetchFirstColumn('SELECT item_id FROM captain_ship_item WHERE captain_id = ?', [$captain]);
            self::assertEqualsCanonicalizing(['hero-merchant', ...Refits::names($flags)], $items);
            self::assertSame('hero-merchant', $this->db()->fetchOne('SELECT active_hull FROM captain WHERE id = ?', [$captain]));
            self::assertSame($flags, (int) $this->db()->fetchOne('SELECT refits FROM movement_actor WHERE captain_id = ?', [$captain]));
        }
        $this->client->loginUser($this->user('Another master'));
        $this->postJson(self::VENICE, self::SWEEPS, $pin);
        self::assertSame('captain_unknown', $this->errorCode());
        self::assertSame([], self::getContainer()->get(LedgerAudit::class)->checkAll());
    }

    /** @param array<string, string> $pin */
    private function dock(array $pin = []): void
    {
        $this->postJson('/api/v1/movement/join', self::JOIN, $pin);
        self::assertResponseIsSuccessful();
        $this->postJson('/api/v1/movement/dock/gn-3164603', ['epoch' => 1], $pin);
        self::assertResponseIsSuccessful();
    }
}
