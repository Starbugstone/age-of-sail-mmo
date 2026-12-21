<?php

declare(strict_types=1);

namespace App\Tests\Functional;

use App\Duel\DuelStore;
use App\Economy\LedgerAudit;
use App\Entity\User;
use App\Movement\Pose;
use App\Tests\KrakenFleet;
use Symfony\Component\Clock\ClockInterface;
use Symfony\Component\Clock\Test\ClockSensitiveTrait;

final class NpcCombatTest extends WebCase
{
    use ClockSensitiveTrait;

    private const API = '/api/v1/movement/';
    private const JOIN = ['sceneId' => 'sea:mediterranean', 'hullId' => 'hero-merchant'];
    private const TIME = 1797163200;
    private ClockInterface $clock;

    private function join(Pose $pose, int $offset = 0, int $pairs = 4): User
    {
        $this->clock = static::mockTime('@'.(self::TIME + $offset));
        $user = $this->user('Navigator');
        KrakenFleet::outfit($this->db(), (int) $user->getId(), $pose, (self::TIME + $offset) * 1000, $pairs);
        $this->client->loginUser($user);
        $this->postJson(self::API.'join', self::JOIN);
        self::assertResponseIsSuccessful();

        return $user;
    }

    /** @return array<string,mixed> */
    private function sync(int $seconds = 0, int $epoch = 2): array
    {
        $this->clock->sleep($seconds);
        $this->postJson(self::API.'sync', ['epoch' => $epoch]);
        self::assertResponseIsSuccessful();

        return $this->json();
    }

    /** @return array<string,mixed> */
    private function refuse(): array
    {
        $toll = $this->sync()['toll'];
        self::assertSame('open', $toll['status']);
        $refusal = ['epoch' => 2, 'action' => 'refuse', 'commandId' => 'refuse-offshore-1', 'issuedMs' => $toll['issuedMs'], 'targetId' => $toll['targetId']];
        $this->postJson(self::API.'factions/toll', $refusal);
        self::assertResponseIsSuccessful();
        $receipt = $this->json();
        self::assertSame(0, $receipt['amountMinor']);
        $this->postJson(self::API.'factions/toll', $refusal);
        self::assertSame($receipt, $this->json());
        self::assertSame(1, (int) $this->db()->fetchOne('SELECT COUNT(*) FROM duel WHERE defender_id IS NULL'));
        self::assertSame($receipt['duel']['endMs'] + 60000, (int) $this->db()->fetchOne('SELECT until_ms FROM pirate_toll'));

        return $receipt['duel'];
    }

    public function testArmedRefusalPrivateSightsRealCargoAndRejoin(): void
    {
        $owner = $this->join(new Pose(110122, -209138, deg2rad(145), 0));
        self::assertSame(['hullId' => 'hero-merchant', 'hull' => 100, 'revision' => 0, 'pricePerPointMinor' => 100], $this->json()['condition']);
        $fight = $this->refuse();
        self::assertSame(100, $fight['npc']['startHull']);
        self::assertSame('countdown', $fight['phase']);
        self::assertSame(-136459, $fight['opponentId']);
        self::assertSame('pirate', $fight['npc']['role']);
        self::assertSame('broadside', $fight['npc']['tactic']);
        self::assertSame(15000, $fight['npc']['warningMs']);
        self::assertSame(3, $fight['npc']['gunPairs']);
        self::assertArrayNotHasKey('intent', $fight['npc']['plan']);
        self::assertArrayNotHasKey('escort', $fight['npc']);
        $this->postJson(self::API.'hail/-136459', ['epoch' => 2]);
        self::assertSame('out_of_range', $this->errorCode());
        $this->postJson(self::API.'factions', ['commandId' => 'report-during-chase', 'epoch' => 2, 'targetId' => -136459, 'action' => 'report', 'sequence' => 0]);
        self::assertSame('out_of_range', $this->errorCode());
        $order = ['epoch' => 2, 'id' => $fight['id'], 'revision' => 1, 'order' => 'fire', 'commandId' => 'patrol-broadside-1', 'side' => 'starboard'];
        $this->postJson(self::API.'duel', $order);
        self::assertSame('duel_wait', $this->errorCode());
        $this->postJson(self::API.'duel', $order + ['damage' => 99]);
        self::assertResponseStatusCodeSame(422);
        foreach (['leave', 'anchor/down'] as $path) {
            $this->postJson(self::API.$path, ['epoch' => 2]);
            self::assertSame('duel_engaged', $this->errorCode());
        }
        $this->postJson(self::API.'voyage', ['epoch' => 2, 'commandId' => 'illegal-voyage-111', 'waypoints' => [['x' => 110122, 'z' => -205000]], 'sails' => 'full']);
        self::assertSame('duel_engaged', $this->errorCode());
        $other = $this->user('Observer');
        $this->client->loginUser($other);
        $this->postJson(self::API.'join', self::JOIN);
        self::assertArrayNotHasKey('duel', $this->json());
        $this->postJson(self::API.'duel', $order);
        self::assertSame('duel_closed', $this->errorCode());
        $this->client->loginUser($owner);
        $wait = $this->sync(14);
        self::assertSame([], $wait['duel']['volleys']);
        self::assertSame(1000, $wait['nextPollMs']);
        self::assertNotContains(-136459, array_column($wait['roster'], 'actorId'));
        $ready = $this->sync(2)['duel'];
        self::assertTrue($ready['bears']);
        self::assertSame('reload', $ready['npc']['tactic']);
        self::assertSame(22000, $ready['npc']['reloadMs']);
        self::assertSame(-136459, $ready['volleys'][0]['actorId']);
        self::assertSame(100, $ready['hull']);
        $this->postJson(self::API.'duel', [...$order, 'side' => 'port']);
        self::assertSame('duel_angle', $this->errorCode());
        $this->postJson(self::API.'duel', $order);
        self::assertResponseIsSuccessful();
        $fire = $this->json();
        self::assertSame(1, $fire['opened']);
        self::assertSame(7, $fire['duel']['reserve']);
        self::assertSame(3, $fire['duel']['pairs']);
        $this->postJson(self::API.'duel', $order);
        self::assertSame($fire, $this->json());
        $this->postJson(self::API.'duel', [...$order, 'revision' => 2, 'commandId' => 'patrol-broadside-2']);
        self::assertSame('duel_reload', $this->errorCode());
        $after = $this->sync(4)['duel'];
        self::assertSame(88, $after['hull']);
        self::assertSame(86, $after['opponentHull']);
        self::assertSame(3, $after['hits']);
        self::assertSame([3, 3], array_map('intval', $this->db()->fetchFirstColumn('SELECT units FROM captain_cargo')));
        self::assertSame(2, (int) $this->db()->fetchOne("SELECT COUNT(*) FROM ledger_entry WHERE counterparty='sink:duel' AND delta = -1"));
        self::assertSame([], static::getContainer()->get(LedgerAudit::class)->checkAll());
        $this->postJson(self::API.'join', self::JOIN);
        self::assertSame(88, $this->json()['duel']['hull']);
        self::assertSame(100, $this->json()['condition']['hull']);
        self::assertSame(7, $this->json()['duel']['reserve']);
        $this->postJson(self::API.'duel', $order);
        self::assertSame('superseded', $this->errorCode());
        $this->clock->sleep(55);
        $this->postJson(self::API.'join', self::JOIN);
        self::assertSame('disconnected', $this->json()['duel']['result']);
        self::assertSame((self::TIME + 70) * 1000, $this->json()['duel']['resolvedMs']);
        $condition = $this->json()['condition'];
        self::assertSame($this->json()['duel']['hull'], $condition['hull']);
        self::assertLessThan(88, $condition['hull']);
        self::assertSame(1, $condition['revision']);
        self::assertSame($condition, $this->sync(1, 4)['sea']['condition']);
    }

    public function testBatteredShipStartsAtItsLastConditionAndSurvivesDefeat(): void
    {
        $this->join(new Pose(110122, -209138, deg2rad(145), 0));
        $this->db()->update('captain_ship_item', ['hull_damage' => 60, 'condition_revision' => 8], ['item_id' => 'hero-merchant']);
        $fight = $this->refuse();
        self::assertSame(40, $fight['hull']);
        self::assertSame(40, $fight['npc']['startHull']);
        self::assertSame(100, $fight['opponentHull']);
        $poll = $this->sync(20);
        self::assertSame(28, $poll['duel']['hull']);
        self::assertSame(40, $poll['sea']['condition']['hull']);
        for ($i = 0; !$poll['duel']['result'] && $i < 9; ++$i) {
            $poll = $this->sync(30);
        }
        self::assertSame('defeat', $poll['duel']['result']);
        self::assertSame(0, $poll['duel']['hull']);
        self::assertSame(35, $poll['sea']['condition']['hull']);
        self::assertSame(9, $poll['sea']['condition']['revision']);
        $this->postJson(self::API.'join', self::JOIN);
        self::assertSame($poll['sea']['condition'], $this->json()['condition']);
        self::assertSame(0, (int) $this->db()->fetchOne("SELECT COUNT(*) FROM action_receipt WHERE command = 'repair'"));
        self::assertSame([], static::getContainer()->get(LedgerAudit::class)->checkAll());
    }

    public function testSailingBeyondThePatrolKeepsTheDamageAlreadyReceived(): void
    {
        $this->join(new Pose(110122, -209138, deg2rad(145), 0));
        $this->refuse();
        self::assertSame(88, $this->sync(20)['duel']['hull']);
        $this->postJson(self::API.'intent', ['epoch' => 2, 'seq' => 1, 'headingDeg' => 145, 'sails' => 'full', 'rowing' => true]);
        self::assertResponseIsSuccessful();
        $poll = $this->sync(30);
        for ($i = 0; !$poll['duel']['result'] && $i < 7; ++$i) {
            $poll = $this->sync(30);
        }
        self::assertSame('escaped', $poll['duel']['result']);
        self::assertLessThanOrEqual(88, $poll['duel']['hull']);
        self::assertSame($poll['duel']['hull'], $poll['sea']['condition']['hull']);
        self::assertSame(1, $poll['sea']['condition']['revision']);
    }

    public function testDrivingOffThePatrolKeepsTheDamageAndTheSpentPowder(): void
    {
        $this->join(new Pose(110122, -209138, deg2rad(145), 0));
        $fight = $this->refuse();
        // Bring the patrol within one broadside of its retreat threshold.
        $this->db()->executeStatement("UPDATE duel SET state = JSON_SET(state, '$.defender.hull', 45)");
        $this->clock->sleep(16);
        $order = ['epoch' => 2, 'id' => $fight['id'], 'revision' => 1, 'order' => 'fire', 'commandId' => 'drive-patrol-off', 'side' => 'starboard'];
        $this->postJson(self::API.'duel', $order);
        self::assertResponseIsSuccessful();
        $receipt = $this->json();
        $at = $this->sync(20);
        self::assertSame('victory', $at['duel']['result']);
        self::assertSame(88, $at['sea']['condition']['hull']);
        $this->postJson(self::API.'duel', $order);
        self::assertSame($receipt, $this->json());
        self::assertSame($at['sea']['condition'], $this->sync(1)['sea']['condition']);
        self::assertSame([3, 3], array_map('intval', $this->db()->fetchFirstColumn('SELECT units FROM captain_cargo')));
    }

    public function testAnAbandonedPursuitSettlesThroughLeaseExpiryBeforeItsReplayIsPruned(): void
    {
        $this->join(new Pose(110122, -209138, deg2rad(145), 0));
        $this->refuse();
        $this->clock->sleep(172800);
        $store = self::getContainer()->get(DuelStore::class);
        $now = (int) $this->clock->now()->format('Uv');
        self::assertSame(1, $store->cleanup($now));
        self::assertSame(0, $store->cleanup($now));
        $this->postJson(self::API.'join', self::JOIN);
        self::assertResponseIsSuccessful();
        self::assertArrayNotHasKey('duel', $this->json());
        self::assertSame(76, $this->json()['condition']['hull']);
        self::assertSame(1, $this->json()['condition']['revision']);
        self::assertSame(0, (int) $this->db()->fetchOne("SELECT SUM(hull_damage) FROM captain_ship_item WHERE item_id <> 'hero-merchant'"));
    }

    public function testCleanupPreservesAMismatchedHullForRecoveryAndPrunesOtherReplays(): void
    {
        $this->join(new Pose(110122, -209138, deg2rad(145), 0));
        $fight = $this->refuse();
        $db = $this->db();
        // Simulate out-of-band damage. A second, already settled replay is also due.
        $db->update('captain_ship_item', ['hull_damage' => 5], ['item_id' => 'hero-merchant']);
        $db->executeStatement('INSERT INTO duel (challenger_id, expires_ms, resolved_ms, state)
            SELECT challenger_id, expires_ms, expires_ms, state FROM duel WHERE id = ?', [$fight['id']]);
        $this->clock->sleep(172800);
        $store = self::getContainer()->get(DuelStore::class);
        $now = (int) $this->clock->now()->format('Uv');
        self::assertSame(1, $store->cleanup($now));
        self::assertSame($fight['id'], (int) $db->fetchOne('SELECT id FROM duel WHERE resolved_ms IS NULL'));
        self::assertSame(5, (int) $db->fetchOne("SELECT hull_damage FROM captain_ship_item WHERE item_id = 'hero-merchant'"));

        $db->update('captain_ship_item', ['hull_damage' => 0], ['item_id' => 'hero-merchant']);
        self::assertSame(0, $store->cleanup($now));
        self::assertSame(1, $store->cleanup($now + 3600001));
        self::assertSame(24, (int) $db->fetchOne("SELECT hull_damage FROM captain_ship_item WHERE item_id = 'hero-merchant'"));
    }

    public function testAnEntireBatchOfMismatchesCannotBlockLaterReplays(): void
    {
        $this->join(new Pose(110122, -209138, deg2rad(145), 0));
        $id = $this->refuse()['id'];
        $db = $this->db();
        $db->update('captain_ship_item', ['hull_damage' => 5], ['item_id' => 'hero-merchant']);
        // Fill the oldest batch with copies of the same unrecoverable record.
        for ($i = 1; $i < 25; ++$i) {
            $db->executeStatement('INSERT INTO duel (challenger_id, expires_ms, state)
                SELECT challenger_id, expires_ms, state FROM duel WHERE id = ?', [$id]);
        }
        $db->executeStatement('INSERT INTO duel (challenger_id, expires_ms, resolved_ms, state)
            SELECT challenger_id, expires_ms + 1, expires_ms, state FROM duel WHERE id = ?', [$id]);
        $this->clock->sleep(172800);
        $now = (int) $this->clock->now()->format('Uv');
        $store = self::getContainer()->get(DuelStore::class);
        self::assertSame(0, $store->cleanup($now));
        self::assertSame(1, $store->cleanup($now + 60000));
        self::assertSame(25, (int) $db->fetchOne('SELECT COUNT(*) FROM duel WHERE resolved_ms IS NULL AND expires_ms < ?', [$now]));
        self::assertSame(5, (int) $db->fetchOne("SELECT hull_damage FROM captain_ship_item WHERE item_id = 'hero-merchant'"));
    }

    public function testAnOlderPursuitKeepsTheOriginalTemporaryDamageTerms(): void
    {
        $this->join(new Pose(110122, -209138, deg2rad(145), 0));
        $this->refuse();
        $this->db()->executeStatement("UPDATE duel SET state = JSON_REMOVE(state, '$.npc.startHull')");
        $this->clock->sleep(55);
        $this->postJson(self::API.'join', self::JOIN);
        self::assertResponseIsSuccessful();
        self::assertArrayNotHasKey('startHull', $this->json()['duel']['npc']);
        self::assertLessThan(100, $this->json()['duel']['hull']);
        self::assertSame(100, $this->json()['condition']['hull']);
        self::assertSame(0, $this->json()['condition']['revision']);
    }

    public function testScheduledConvoyEscortFiresOnThePirateOnly(): void
    {
        $this->join(new Pose(-999200, -125684, 0, 0), 50);
        $fight = $this->refuse();
        self::assertSame(-2195, $fight['opponentId']);
        $ally = $fight['npc']['escort'];
        self::assertSame(-2188, $ally['id']);
        self::assertSame('Salt Rose of Dellys', $ally['name']);
        self::assertSame('lateen-coaster', $ally['hullId']);
        self::assertSame(1, $ally['gunPairs']);
        self::assertSame($ally['id'], $ally['plan']['actorId']);
        self::assertArrayNotHasKey('intent', $ally['plan']);
        $at = $this->sync(20);
        $battle = $at['duel'];
        self::assertSame([-2195, -2188], array_column($battle['volleys'], 'actorId'));
        self::assertSame(88, $battle['hull']);
        self::assertSame(96, $battle['opponentHull']);
        self::assertSame(0, $battle['hits']);
        self::assertSame(0, $battle['fired']);
        self::assertSame(4, $battle['pairs']);
        self::assertSame(0, (int) $this->db()->fetchOne("SELECT COUNT(*) FROM ledger_entry WHERE counterparty = 'sink:duel'"));
        self::assertSame(0, (int) $this->db()->fetchOne('SELECT COUNT(*) FROM merchant_assignment'));
        self::assertContains(11, array_column($at['sea']['merchants'], 'slot'));
        self::assertContains(18, array_column($at['sea']['merchants'], 'slot'));
    }

    public function testTributeDemandOnAnUnarmedTraderBringsItsEscortToTheFight(): void
    {
        $this->join(new Pose(1594890, -291235, 0, 0));
        $order = ['commandId' => 'convoy-menace-order', 'epoch' => 2, 'targetId' => -644, 'action' => 'menace', 'sequence' => 0];
        $this->postJson(self::API.'factions', $order);
        self::assertResponseIsSuccessful();
        $answer = $this->json();
        self::assertSame(-15, $answer['standing']['reputation']);
        $fight = $answer['receipt']['duel'];
        self::assertSame('escort', $fight['npc']['role']);
        self::assertSame(100, $fight['npc']['startHull']);
        self::assertSame(-652, $fight['opponentId']);
        self::assertSame('Black Laurel of Kyrenia', $fight['opponentName']);
        self::assertArrayNotHasKey('escort', $fight['npc']);
        $this->postJson(self::API.'factions', $order);
        self::assertSame($answer, $this->json());
        self::assertSame(-652, $this->sync(20)['duel']['volleys'][0]['actorId']);
        self::assertSame(1, (int) $this->db()->fetchOne('SELECT COUNT(*) FROM duel'));
        self::assertSame([], static::getContainer()->get(LedgerAudit::class)->checkAll());
    }

    public function testEscortsDoNotEngageInShelter(): void
    {
        $this->join(new Pose(384218, 379209, 0, 0));
        $this->postJson(self::API.'factions', ['commandId' => 'sheltered-menace-order', 'epoch' => 2, 'targetId' => -4, 'action' => 'menace', 'sequence' => 0]);
        self::assertResponseIsSuccessful();
        self::assertSame(-15, $this->json()['standing']['reputation']);
        self::assertArrayNotHasKey('duel', $this->json()['receipt']);
        self::assertArrayNotHasKey('duel', $this->sync());
    }

    public function testAnExposedEscortDoesNotFightForATargetInsideTheHarbourLimit(): void
    {
        // Salt Lark of Pantelleria and the player are outside. The threatened
        // mail packet, Golden Star of Kamma, is just inside the protected ring.
        $this->join(new Pose(-329864, -129767, 0, 0));
        $this->postJson(self::API.'factions', ['commandId' => 'sheltered-packet-order', 'epoch' => 2, 'targetId' => -118182, 'action' => 'menace', 'sequence' => 0]);
        self::assertResponseIsSuccessful();
        self::assertArrayNotHasKey('duel', $this->json()['receipt']);
        self::assertArrayNotHasKey('duel', $this->sync());
    }

    public function testHelmCrossingTheShoreLimitEndsPursuitBeforeAnyShot(): void
    {
        $this->join(new Pose(-1102793, -150569, M_PI, 0));
        self::assertSame(-1959, $this->refuse()['opponentId']);
        $this->postJson(self::API.'intent', ['epoch' => 2, 'seq' => 1, 'headingDeg' => 180, 'sails' => 'full', 'rowing' => true]);
        self::assertResponseIsSuccessful();
        $fight = $this->sync(20)['duel'];
        self::assertSame('sheltered', $fight['result']);
        self::assertSame([], $fight['volleys']);
        self::assertSame(100, $fight['hull']);
        self::assertSame($fight, $this->sync(5)['duel']);
    }

    public function testDecliningAnOpenOfferAfterReachingShelterIsPeaceful(): void
    {
        $this->join(new Pose(-1102793, -150569, M_PI, 0));
        $offer = $this->sync()['toll'];
        $this->postJson(self::API.'intent', ['epoch' => 2, 'seq' => 1, 'headingDeg' => 180, 'sails' => 'full', 'rowing' => true]);
        self::assertResponseIsSuccessful();
        $this->clock->sleep(20);
        $this->postJson(self::API.'factions/toll', [
            'epoch' => 2, 'action' => 'refuse', 'commandId' => 'refuse-in-shelter',
            'issuedMs' => $offer['issuedMs'], 'targetId' => $offer['targetId'],
        ]);
        self::assertResponseIsSuccessful();
        self::assertSame(0, $this->json()['amountMinor']);
        self::assertArrayNotHasKey('duel', $this->json());
        self::assertArrayNotHasKey('duel', $this->sync());
    }

    public function testASecondPatrolCannotDemandOrSpendDuringTheChase(): void
    {
        $this->join(new Pose(110122, -209138, deg2rad(145), 0), pairs: 0);
        $fight = $this->refuse();
        $this->db()->insert('merchant_assignment', [
            'npc_id' => 1163, 'revision' => 1, 'original_route' => 9, 'route_id' => 1066,
            'name' => 'Second raider', 'hull_id' => 'three-mast-trader', 'phase_ms' => 0, 'since_ms' => self::TIME * 1000, 'trades' => 0,
        ]);
        $answer = $this->sync(15);
        self::assertContains(1163, array_column(array_column($answer['sea']['merchants'], 'npc'), 'id'));
        self::assertSame($fight['id'], $answer['duel']['id']);
        self::assertTrue($answer['duel']['bears']);
        self::assertFalse($answer['duel']['canFire']);
        self::assertArrayNotHasKey('toll', $answer);
        $this->postJson(self::API.'duel', ['epoch' => 2, 'id' => $fight['id'], 'revision' => 1, 'order' => 'fire', 'commandId' => 'empty-magazine-1', 'side' => 'starboard']);
        self::assertSame('duel_ammo', $this->errorCode());
        self::assertSame(0, $this->sync(5)['duel']['fired']);
        self::assertSame(0, (int) $this->db()->fetchOne("SELECT COUNT(*) FROM ledger_entry WHERE counterparty='sink:duel'"));
        self::assertSame(1, (int) $this->db()->fetchOne('SELECT COUNT(*) FROM pirate_toll'));
        self::assertSame(7600, (int) $this->db()->fetchOne('SELECT purse_minor FROM captain'));
    }

    public function testHelmOnlyEscapeCannotBypassTheOfflineCooldown(): void
    {
        $this->join(new Pose(-1102793, -150569, M_PI, 0));
        $this->refuse();
        // Renew using only intents. The previous scheduled challenge is now
        // more than two minutes old and the next order crosses into shelter.
        foreach (['furled', 'furled', 'full'] as $i => $sails) {
            $this->clock->sleep(40);
            $this->postJson(self::API.'intent', ['epoch' => 2, 'seq' => $i + 1, 'headingDeg' => 180, 'sails' => $sails, 'rowing' => 'full' === $sails]);
            self::assertResponseIsSuccessful();
        }
        $this->clock->sleep(20);
        $this->postJson(self::API.'voyage', ['epoch' => 2, 'commandId' => 'voyage-after-escape', 'waypoints' => [['x' => -1102793, 'z' => -150000]], 'sails' => 'full']);
        self::assertSame('offline_cooldown', $this->errorCode());
    }
}
