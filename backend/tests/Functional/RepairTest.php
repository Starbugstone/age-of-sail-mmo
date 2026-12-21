<?php

declare(strict_types=1);

namespace App\Tests\Functional;

use App\Captain\CaptainRoster;
use App\Economy\LedgerAudit;
use App\Market\MarketRefusal;
use App\Market\MarketService;
use Symfony\Component\Clock\Test\ClockSensitiveTrait;

final class RepairTest extends WebCase
{
    use ClockSensitiveTrait;

    private const PORT = 'gn-3164603';
    private const MARKET = '/api/v1/markets/'.self::PORT;
    private const JOIN = ['sceneId' => 'sea:mediterranean', 'hullId' => 'hero-merchant'];
    private const ORDER = ['commandId' => 'venice-repair-001', 'epoch' => 1, 'commodity' => 'hero-merchant', 'side' => 'repair', 'units' => 6, 'total' => 600, 'hullBefore' => 76, 'conditionRevision' => 1];

    /** @param array<string,string> $pin */
    private function damagedShip(array $pin = []): void
    {
        $this->postJson('/api/v1/movement/join', self::JOIN, $pin);
        self::assertResponseIsSuccessful();
        $actor = $this->json()['plan']['actorId'];
        $this->postJson('/api/v1/movement/dock/'.self::PORT, ['epoch' => 1], $pin);
        self::assertResponseIsSuccessful();
        $this->postJson(self::MARKET, ['commandId' => 'before-repair-001', 'epoch' => 1, 'commodity' => 'sweeps', 'side' => 'refit', 'units' => 1, 'total' => 5500], $pin);
        self::assertResponseIsSuccessful();
        self::assertSame(100, $this->json()['board']['condition']['hull']);
        $this->db()->executeStatement("UPDATE captain_ship_item i JOIN movement_actor m ON m.captain_id = i.captain_id
            SET i.hull_damage = 24, i.condition_revision = 1 WHERE i.item_id = 'hero-merchant' AND m.id = ?", [$actor]);
    }

    public function testTheLiveAndAwayRosterShowsOnlyAnExteriorWearBand(): void
    {
        $clock = static::mockTime('2026-12-13 12:00:00 UTC');
        $this->client->loginUser($this->user('Shipwright'));
        $this->damagedShip();
        $owner = (int) $this->db()->fetchOne('SELECT id FROM movement_actor');
        $this->client->loginUser($this->user('Lookout'));
        $this->postJson('/api/v1/movement/join', self::JOIN);
        foreach ([76 => null, 75 => 'scarred', 46 => 'scarred', 45 => 'battered', 35 => 'battered'] as $points => $wear) {
            $this->db()->update('captain_ship_item', ['hull_damage' => 100 - $points], ['item_id' => 'hero-merchant']);
            $this->postJson('/api/v1/movement/sync', ['epoch' => 1]);
            self::assertResponseIsSuccessful();
            $ship = array_column($this->json()['roster'], null, 'actorId')[$owner];
            self::assertSame($wear, $ship['wear'] ?? null);
            self::assertSame(null !== $wear, array_key_exists('wear', $ship));
            self::assertSame([], array_diff(array_keys($ship), ['actorId', 'kind', 'name', 'hullId', 'plan', 'wear']));
            self::assertSame(100, $this->json()['sea']['condition']['hull']);
        }
        $clock->sleep(60);
        $this->postJson('/api/v1/movement/join', self::JOIN);
        $this->postJson('/api/v1/movement/sync', ['epoch' => 2]);
        self::assertResponseIsSuccessful();
        $away = array_column($this->json()['roster'], null, 'actorId')[$owner];
        self::assertTrue($away['away']);
        self::assertSame('battered', $away['wear']);
        self::assertSame([], array_diff(array_keys($away), ['actorId', 'kind', 'name', 'hullId', 'plan', 'wear', 'away']));
    }

    public function testPartialAndFullRepairQuoteIdempotentDebitAndCurrentBoard(): void
    {
        static::mockTime('2026-12-13 12:00:00 UTC');
        $this->client->loginUser($this->user('Shipwright'));
        $this->damagedShip();
        $this->client->request('GET', self::MARKET);
        self::assertSame(['hullId' => 'hero-merchant', 'hull' => 76, 'revision' => 1, 'pricePerPointMinor' => 100], $this->json()['board']['condition']);

        $this->postJson(self::MARKET, self::ORDER);
        self::assertResponseIsSuccessful();
        $reply = $this->json();
        $receipt = $reply['receipt'];
        self::assertSame('repair', $receipt['kind']);
        self::assertSame(76, $receipt['hullBefore']);
        self::assertSame(82, $receipt['hullAfter']);
        self::assertSame(600, $receipt['total']);
        self::assertSame(23900, $receipt['purseMinor']);
        self::assertSame(2, $receipt['conditionRevision']);
        self::assertSame($receipt['purseMinor'], $reply['board']['purse']);
        self::assertSame(['sweeps'], $reply['board']['refits']);
        self::assertSame(82, $reply['board']['condition']['hull']);
        self::assertSame([], $reply['board']['hold']);
        $this->postJson(self::MARKET, [...self::ORDER, 'conditionRevision' => 2]);
        self::assertSame('idempotency_conflict', $this->errorCode());
        $this->postJson(self::MARKET, [...self::ORDER, 'commandId' => 'venice-repair-002', 'hullBefore' => 82, 'conditionRevision' => 2, 'units' => 18, 'total' => 1800]);
        self::assertResponseIsSuccessful();
        self::assertSame(100, $this->json()['board']['condition']['hull']);
        self::assertSame(22100, $this->json()['board']['purse']);
        $this->postJson('/api/v1/movement/join', self::JOIN);
        self::assertSame(3, $this->json()['condition']['revision']);
        $this->postJson(self::MARKET, self::ORDER);
        self::assertSame($receipt, $this->json()['receipt']);
        self::assertSame(100, $this->json()['board']['condition']['hull']);
        self::assertSame(22100, $this->json()['board']['purse']);
        self::assertSame([-600, -1800], array_map('intval', $this->db()->fetchFirstColumn("SELECT delta FROM ledger_entry WHERE counterparty='sink:repair' ORDER BY id")));
        self::assertSame([], self::getContainer()->get(LedgerAudit::class)->checkAll());
        $this->db()->executeStatement("UPDATE action_receipt SET response = JSON_SET(response, '$.hullAfter', 99) WHERE command = 'repair'");
        self::assertNotEmpty(self::getContainer()->get(LedgerAudit::class)->checkAll());
    }

    public function testRefuseStaleOverpricedOverrepairUnaffordableAndMalformedOrders(): void
    {
        static::mockTime('2026-12-13 12:00:00 UTC');
        $this->client->loginUser($this->user('Shipwright'));
        $this->damagedShip();
        foreach ([
            ['total' => 599], ['total' => 601], ['hullBefore' => 75], ['conditionRevision' => 0],
            ['units' => 25, 'total' => 2500], ['commodity' => 'lateen-coaster'],
        ] as $edit) {
            $this->postJson(self::MARKET, $edit + self::ORDER);
            self::assertSame('repair_changed', $this->errorCode());
        }
        foreach ([['units' => 0], ['units' => 1.5], ['conditionRevision' => '1'], ['hullBefore' => true], ['hullAfter' => 100], ['maxTotal' => 900], ['total' => null]] as $edit) {
            $this->postJson(self::MARKET, $edit + self::ORDER);
            self::assertSame('invalid_order', $this->errorCode());
        }
        $this->postJson(self::MARKET, ['epoch' => 2] + self::ORDER);
        self::assertSame('helm_required', $this->errorCode());
        $this->db()->executeStatement('UPDATE captain SET purse_minor = 599');
        $this->postJson(self::MARKET, self::ORDER);
        self::assertSame('insufficient_balance', $this->errorCode());
        self::assertSame(599, (int) $this->db()->fetchOne('SELECT purse_minor FROM captain'));
        self::assertSame(24, (int) $this->db()->fetchOne("SELECT hull_damage FROM captain_ship_item WHERE item_id='hero-merchant'"));
        self::assertSame(1, (int) $this->db()->fetchOne("SELECT condition_revision FROM captain_ship_item WHERE item_id='hero-merchant'"));
        self::assertSame(0, (int) $this->db()->fetchOne("SELECT COUNT(*) FROM action_receipt WHERE command='repair'"));
        self::assertSame(0, (int) $this->db()->fetchOne("SELECT COUNT(*) FROM ledger_entry WHERE counterparty='sink:repair'"));
    }

    public function testIdenticalQuotesOnTwoOwnedHullsRemainSeparateAndRollbackWithPayment(): void
    {
        static::mockTime('2026-12-13 12:00:00 UTC');
        $user = $this->user('Shipwright');
        $this->client->loginUser($user);
        $this->damagedShip();
        $db = $this->db();
        $uid = (int) $user->getId();
        $captain = (int) $db->fetchOne('SELECT id FROM captain WHERE user_id = ?', [$uid]);
        $market = self::getContainer()->get(MarketService::class);
        $order = self::ORDER;
        $key = $order['commandId'];
        unset($order['commandId']);

        // A second hull is a fixture. The Mediterranean yard currently sells fittings only.
        $db->beginTransaction();
        try {
            $db->insert('captain_ship_item', [
                'captain_id' => $captain, 'item_id' => 'lateen-coaster', 'hull_damage' => 24, 'condition_revision' => 1,
                'price_paid_minor' => 0, 'acquired_at' => '2026-12-13 12:00:00',
            ]);
            $db->update('captain', ['active_hull' => 'lateen-coaster'], ['id' => $captain]);
            $db->update('movement_actor', ['hull_id' => 'lateen-coaster'], ['captain_id' => $captain]);
            try {
                $market->trade($uid, $captain, self::PORT, $key, $order);
                self::fail('An old quote repaired a different ship.');
            } catch (MarketRefusal $e) {
                self::assertSame('repair_changed', $e->reason);
            }
            $market->trade($uid, $captain, self::PORT, $key, [...$order, 'commodity' => 'lateen-coaster']);
            self::assertSame(18, (int) $db->fetchOne("SELECT hull_damage FROM captain_ship_item WHERE item_id='lateen-coaster'"));
            self::assertSame(24, (int) $db->fetchOne("SELECT hull_damage FROM captain_ship_item WHERE item_id='hero-merchant'"));
            self::assertSame(23900, (int) $db->fetchOne('SELECT purse_minor FROM captain WHERE id = ?', [$captain]));
        } finally {
            $db->rollBack();
        }
        self::assertSame(24500, (int) $db->fetchOne('SELECT purse_minor FROM captain WHERE id = ?', [$captain]));
        self::assertSame(0, (int) $db->fetchOne("SELECT COUNT(*) FROM action_receipt WHERE command='repair'"));
        self::assertSame([], self::getContainer()->get(LedgerAudit::class)->checkAll());
    }

    public function testOnlyThePinnedShipCanPayAtItsOwnDock(): void
    {
        static::mockTime('2026-12-13 12:00:00 UTC');
        $user = $this->user('Fleet');
        $roster = self::getContainer()->get(CaptainRoster::class);
        $first = $roster->commission($user, 'Lead ship', self::PORT);
        $this->depositFixture($user, $first);
        $other = $roster->commission($user, 'Second ship', self::PORT);
        $pin = ['HTTP_X_MAESTRALE_CAPTAIN' => (string) $first];
        $this->client->loginUser($user);
        $this->damagedShip($pin);
        $this->postJson('/api/v1/movement/join', self::JOIN);
        self::assertSame(100, $this->json()['condition']['hull']);
        $this->postJson(self::MARKET, self::ORDER);
        self::assertSame('dock_required', $this->errorCode());
        $this->postJson('/api/v1/movement/dock/'.self::PORT, ['epoch' => 1]);
        $this->postJson(self::MARKET, self::ORDER);
        self::assertSame('repair_changed', $this->errorCode());
        $this->postJson('/api/v1/markets/gn-3188763', self::ORDER, $pin);
        self::assertSame('not_at_quay', $this->errorCode());
        $this->postJson(self::MARKET, self::ORDER, $pin);
        self::assertResponseIsSuccessful();
        self::assertSame(82, $this->json()['board']['condition']['hull']);
        self::assertSame(0, (int) $this->db()->fetchOne('SELECT purse_minor FROM captain WHERE id=?', [$other]));
        $this->client->request('GET', self::MARKET);
        self::assertSame(100, $this->json()['board']['condition']['hull']);
        self::assertSame([], self::getContainer()->get(LedgerAudit::class)->checkAll());
    }
}
