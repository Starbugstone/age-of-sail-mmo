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

final class DuelTest extends WebCase
{
    use ClockSensitiveTrait;

    private const API = '/api/v1/movement/';
    private const JOIN = ['sceneId' => 'sea:mediterranean', 'hullId' => 'hero-merchant'];
    private const X = -968000;
    private const Z = 448000;
    private ClockInterface $clock;

    protected function setUp(): void
    {
        parent::setUp();
        // One hour before a Kraken moves into the Gulf of Lion.
        $this->clock = static::mockTime('@1795546800');
    }

    private function now(): int
    {
        return (int) $this->clock->now()->format('Uv');
    }

    /** @return array{User,int} */
    private function join(string $name, int $dx = 0, int $pairs = 4, float $heading = 0, int $z = self::Z): array
    {
        $user = $this->user($name);
        KrakenFleet::outfit($this->db(), (int) $user->getId(), new Pose(self::X + $dx, $z, $heading, 0), $this->now(), $pairs);
        $this->client->loginUser($user);
        $this->postJson(self::API.'join', self::JOIN);
        self::assertResponseIsSuccessful();
        self::assertSame(2, $this->json()['epoch']);

        return [$user, $this->json()['plan']['actorId']];
    }

    /** @return array<string,mixed> */
    private function poll(User $user, int $epoch = 2): array
    {
        $this->client->loginUser($user);
        $this->postJson(self::API.'sync', ['epoch' => $epoch]);
        self::assertResponseIsSuccessful();

        return $this->json();
    }

    /** @return array<string,mixed> */
    private function order(User $user, string $action, int $id, int $revision = 1, ?string $error = null, string $side = 'starboard', string $tag = ''): array
    {
        $this->client->loginUser($user);
        $body = ['epoch' => 2, 'order' => $action, 'commandId' => 'duel-action-test-'.$action.'-'.$revision.$tag];
        $body += 'invite' === $action ? ['targetId' => $id] : ['id' => $id, 'revision' => $revision];
        if ('fire' === $action) {
            $body['side'] = $side;
        }
        $this->postJson(self::API.'duel', $body);
        if ($error) {
            self::assertSame($error, $this->errorCode(), (string) $this->client->getResponse()->getContent());
        } else {
            self::assertResponseIsSuccessful();
        }

        return $this->json();
    }

    public function testConsentPrivateStateRealAmmoReloadReplayAndRejoin(): void
    {
        [$alice, $a] = $this->join('Alice');
        [$bob, $b] = $this->join('Bob', 230, 2);
        [$observer] = $this->join('Observer', 400);
        $this->db()->executeStatement("UPDATE captain_ship_item i JOIN captain c ON c.id = i.captain_id
            SET i.hull_damage = 45, i.condition_revision = 3 WHERE i.item_id = 'hero-merchant' AND c.user_id = ?", [$bob->getId()]);
        $offer = $this->order($alice, 'invite', $b);
        self::assertSame($offer, $this->order($alice, 'invite', $b));
        $id = $offer['duel']['id'];
        self::assertTrue($offer['duel']['outgoing']);
        self::assertSame($b, $offer['duel']['opponentId']);
        self::assertSame('Bob', $offer['duel']['opponentName']);
        self::assertSame(4, $offer['duel']['pairs']);
        self::assertSame(550, $offer['duel']['maxRangeM']);
        self::assertSame($this->now() + 30000, $offer['duel']['expiresMs']);
        $pending = $this->poll($bob);
        self::assertSame(55, $pending['sea']['condition']['hull']);
        self::assertSame(100, $pending['duel']['hull']);
        self::assertSame(1000, $pending['nextPollMs']);
        self::assertFalse($pending['duel']['outgoing']);
        self::assertSame('invited', $pending['duel']['phase']);
        self::assertSame(2, $pending['duel']['pairs']);
        self::assertArrayNotHasKey('opponentPairs', $pending['duel']);
        self::assertArrayNotHasKey('duel', $this->poll($observer));
        $this->order($observer, 'accept', $id, error: 'duel_closed');
        $this->order($alice, 'accept', $id, error: 'duel_stale');
        $this->order($alice, 'fire', $id, error: 'duel_wait');
        $accept = $this->order($bob, 'accept', $id);
        self::assertSame($accept, $this->order($bob, 'accept', $id));
        self::assertSame('countdown', $accept['duel']['phase']);
        self::assertSame($this->now() + 6000, $accept['duel']['startMs']);
        self::assertSame(2, $accept['duel']['revision']);
        self::assertSame(0, $accept['opened']);
        self::assertSame(0, (int) $this->db()->fetchOne("SELECT COUNT(*) FROM action_receipt WHERE command = 'duel_ammo'"));
        $this->clock->sleep(6);
        self::assertTrue($this->poll($alice)['duel']['canFire']);
        $fire = $this->order($alice, 'fire', $id);
        self::assertSame(1, $fire['opened']);
        self::assertSame(7, $fire['duel']['reserve']);
        self::assertSame(3, $fire['duel']['pairs']);
        self::assertSame(3, $fire['duel']['fired']);
        self::assertSame(22000, $fire['duel']['reloadMs']);
        self::assertSame(100, $fire['duel']['opponentHull']);
        self::assertSame($fire, $this->order($alice, 'fire', $id));
        $this->order($alice, 'fire', $id, 1, 'idempotency_conflict', 'port');
        $this->order($alice, 'fire', $id, 2, 'duel_reload');
        $seen = $this->poll($bob)['duel'];
        self::assertSame('port', $seen['side']);
        self::assertSame(2, $seen['pairs']);
        self::assertSame(0, $seen['fired']);
        self::assertSame($fire['duel']['volleys'], $seen['volleys']);
        $volley = $seen['volleys'][0];
        self::assertSame($a, $volley['actorId']);
        self::assertSame([4, 6, 4], array_column($volley['rounds'], 'damage'));
        self::assertEquals([-4, -4, -4], array_column($volley['rounds'], 'hitX'));
        self::assertEquals([0, 0, 0], array_column($volley['rounds'], 'hitZ'));
        self::assertSame([$this->now() + 2000, $this->now() + 2130, $this->now() + 2260], array_column($volley['rounds'], 'dueMs'));
        $this->clock->sleep(2);
        self::assertSame(96, $this->poll($bob)['duel']['hull']);
        $this->clock->sleep(1);
        $this->client->loginUser($alice);
        $this->postJson(self::API.'join', self::JOIN);
        self::assertResponseIsSuccessful();
        $sync = $this->poll($alice, 3);
        self::assertSame(44, $sync['sea']['loadPermille']);
        self::assertSame(86, $sync['duel']['opponentHull']);
        self::assertSame(3, $sync['duel']['hits']);
        self::assertSame(7, $sync['duel']['reserve']);
        self::assertSame(86, $this->poll($bob)['duel']['hull']);
        $this->clock->sleep(55);
        $this->postJson(self::API.'join', self::JOIN);
        self::assertSame('disconnected', $this->json()['duel']['result']);
        self::assertSame($pending['sea']['condition'], $this->json()['condition']);
        self::assertSame(1, (int) $this->db()->fetchOne("SELECT COUNT(*) FROM action_receipt WHERE command = 'duel_ammo'"));
        self::assertSame(2, (int) $this->db()->fetchOne("SELECT COUNT(*) FROM ledger_entry WHERE counterparty = 'sink:duel' AND delta = -1"));
        self::assertSame([], self::getContainer()->get(LedgerAudit::class)->checkAll());
    }

    public function testMalformedGuestDistantOwnAndUnarmedShipsNeverEnterADuel(): void
    {
        $body = ['epoch' => 2, 'order' => 'invite', 'commandId' => 'duel-bad-requests', 'targetId' => 1];
        $this->postJson(self::API.'duel', $body);
        self::assertResponseStatusCodeSame(401);
        $this->postJson('/api/v1/auth/guest', []);
        self::assertResponseStatusCodeSame(201);
        $this->postJson(self::API.'join', self::JOIN);
        $guest = $this->json()['plan']['actorId'];
        $this->postJson(self::API.'duel', $body);
        self::assertSame('registered_only', $this->errorCode());
        $this->client->getCookieJar()->clear();
        [$alice, $a] = $this->join('Alice');
        $this->postJson(self::API.'duel', $body + ['damage' => 100]);
        self::assertSame('validation_failed', $this->errorCode());
        $this->postJson(self::API.'duel', ['epoch' => 2, 'order' => 'fire', 'commandId' => 'duel-false-side-1', 'id' => 1, 'revision' => 1]);
        self::assertSame('validation_failed', $this->errorCode());
        $this->order($alice, 'invite', $a, error: 'duel_peer');
        $this->order($alice, 'invite', $guest, error: 'duel_peer');
        [, $far] = $this->join('Distant', 501);
        $this->order($alice, 'invite', $far, error: 'duel_distance');
        [$bob, $b] = $this->join('Bob', 230, 0);
        $this->order($alice, 'invite', $b, error: 'duel_unavailable');
        $this->order($bob, 'invite', $a, error: 'duel_ammo');
        $this->db()->executeStatement('UPDATE movement_actor SET refits = 0 WHERE id = ?', [$b]);
        $this->order($bob, 'invite', $a, error: 'duel_guns');
        self::assertSame(0, (int) $this->db()->fetchOne('SELECT COUNT(*) FROM duel'));
    }

    public function testOfferRequiresExposedWatersAndBothCaptainsAtTheHelm(): void
    {
        [$alice, $a] = $this->join('Alice');
        [, $b] = $this->join('Bob', 150);
        $this->db()->update('movement_actor', ['anchored' => 1], ['id' => $a]);
        $this->order($alice, 'invite', $b, error: 'duel_helm');
        $this->db()->update('movement_actor', ['anchored' => 0], ['id' => $a]);
        $this->db()->update('movement_actor', ['cast_ms' => $this->now()], ['id' => $b]);
        $this->order($alice, 'invite', $b, error: 'duel_helm');
        $this->db()->update('movement_actor', ['cast_ms' => null], ['id' => $b]);
        $pose = self::getContainer()->get(\App\Movement\MovementData::class)->spawn();
        foreach ([$a, $b] as $i => $ship) {
            $this->db()->executeStatement("UPDATE movement_actor SET plan = JSON_SET(plan, '$.start.x', ?, '$.start.z', ?) WHERE id = ?", [(int) $pose->x + 80 * $i, (int) $pose->z, $ship], [\Doctrine\DBAL\ParameterType::INTEGER, \Doctrine\DBAL\ParameterType::INTEGER, \Doctrine\DBAL\ParameterType::INTEGER]);
        }
        $this->order($alice, 'invite', $b, error: 'duel_waters');
        self::assertArrayNotHasKey('duel', $this->poll($alice));
    }

    public function testOnlyTheRecipientCanDeclineAndTheSenderCanWithdrawAnOffer(): void
    {
        [$alice, $a] = $this->join('Alice');
        [$bob, $b] = $this->join('Bob', 150);
        $id = $this->order($alice, 'invite', $b)['duel']['id'];
        $this->order($bob, 'cancel', $id, error: 'duel_stale');
        $this->order($alice, 'decline', $id, error: 'duel_stale');
        $this->order($bob, 'invite', $a, error: 'duel_busy');
        $declined = $this->order($bob, 'decline', $id);
        self::assertSame('declined', $declined['duel']['result']);
        self::assertSame('declined', $this->poll($alice)['duel']['result']);
        $this->order($alice, 'invite', $b, error: 'duel_cooldown', tag: '-new');
        $this->order($bob, 'accept', $id, error: 'duel_closed');
        $this->clock->sleep(61);
        foreach ([$alice, $bob] as $user) {
            $this->client->loginUser($user);
            $this->postJson(self::API.'join', self::JOIN);
            self::assertSame(3, $this->json()['epoch']);
        }
        $this->postJson(self::API.'duel', ['epoch' => 3, 'order' => 'invite', 'commandId' => 'duel-return-signal', 'targetId' => $a]);
        self::assertResponseIsSuccessful();
        $new = $this->json()['duel']['id'];
        self::assertGreaterThan($id, $new);
        $this->postJson(self::API.'duel', ['epoch' => 3, 'id' => $new, 'revision' => 1, 'order' => 'cancel', 'commandId' => 'duel-strike-colours']);
        self::assertSame('cancelled', $this->json()['duel']['result']);
        self::assertSame(0, (int) $this->db()->fetchOne("SELECT COUNT(*) FROM action_receipt WHERE command = 'duel_ammo'"));
    }

    public function testNoLeavingByCommandOrAutopilotAndNoUnilateralMidBattleCancellation(): void
    {
        [$alice] = $this->join('Alice');
        [$bob, $b] = $this->join('Bob', 150, 1);
        $id = $this->order($alice, 'invite', $b)['duel']['id'];
        $this->order($bob, 'accept', $id);
        $this->postJson(self::API.'leave', ['epoch' => 2]);
        self::assertSame('duel_engaged', $this->errorCode());
        $this->postJson(self::API.'anchor/down', ['epoch' => 2]);
        self::assertSame('duel_engaged', $this->errorCode());
        $this->postJson(self::API.'voyage', ['epoch' => 2, 'commandId' => 'duel-escape-pilot', 'waypoints' => [['x' => self::X + 2000, 'z' => self::Z]]]);
        self::assertSame('duel_engaged', $this->errorCode());
        $this->clock->sleep(6);
        $this->order($alice, 'cancel', $id, error: 'duel_stale');
        $this->order($bob, 'fire', $id, 2, side: 'port');
        // A forged second acceptance must not terminate a duel when the last pair was opened.
        $this->order($bob, 'accept', $id, 3, 'duel_stale');
        self::assertSame('fighting', $this->poll($alice)['duel']['phase']);
        $this->clock->sleep(1.6);
        self::assertSame(86, $this->poll($alice)['duel']['hull']);
        self::assertSame([], self::getContainer()->get(LedgerAudit::class)->checkAll());
    }

    public function testLeaseLossEndsBothSidesAndOldTabCannotResumeFire(): void
    {
        [$alice] = $this->join('Alice');
        [$bob, $b] = $this->join('Bob', 150);
        $id = $this->order($alice, 'invite', $b)['duel']['id'];
        $this->order($bob, 'accept', $id);
        $this->clock->sleep(35);
        $this->poll($bob);
        $this->clock->sleep(16);
        $this->order($bob, 'fire', $id, 2, 'duel_closed', 'port');
        $closed = $this->poll($bob);
        self::assertSame('disconnected', $closed['duel']['result']);
        self::assertSame(3000, $closed['nextPollMs']);
        $this->client->loginUser($alice);
        $this->postJson(self::API.'join', self::JOIN);
        self::assertSame('disconnected', $this->poll($alice, 3)['duel']['result']);
        $this->order($alice, 'fire', $id, error: 'superseded');
        $this->clock->sleep(121);
        $this->postJson(self::API.'join', self::JOIN);
        self::assertArrayNotHasKey('duel', $this->poll($alice, 4));
        self::assertSame(0, (int) $this->db()->fetchOne("SELECT COUNT(*) FROM action_receipt WHERE command = 'duel_ammo'"));
        $store = self::getContainer()->get(DuelStore::class);
        self::assertSame(0, $store->cleanup($this->now()));
        self::assertSame(1, $store->cleanup($this->now() + 2 * 86400000));
        self::assertSame(0, (int) $this->db()->fetchOne('SELECT COUNT(*) FROM duel_action_receipt'));
    }

    public function testTollHasPriorityAndAnUnansweredInvitationExpiresWithoutSeizingTheHelm(): void
    {
        [$alice] = $this->join('Alice');
        [$bob, $b] = $this->join('Bob', 150);
        $id = $this->order($alice, 'invite', $b)['duel']['id'];
        $captain = $this->db()->fetchOne('SELECT captain_id FROM movement_actor WHERE id = ?', [$b]);
        $this->db()->insert('pirate_toll', ['captain_id' => $captain, 'npc_id' => 44, 'issued_ms' => $this->now(), 'deadline_ms' => $this->now() + 20000, 'amount_minor' => 500, 'status' => 'open', 'until_ms' => $this->now() + 60000]);
        $this->order($bob, 'accept', $id, error: 'duel_toll');
        $this->clock->sleep(30);
        $this->order($bob, 'accept', $id, error: 'duel_closed');
        self::assertSame('expired', $this->poll($alice)['duel']['result']);
        self::assertSame('expired', $this->poll($bob)['duel']['result']);
    }

    public function testUnacceptedChallengeCannotPreventLeave(): void
    {
        [$alice] = $this->join('Alice');
        [$bob, $b] = $this->join('Bob', 150);
        $this->order($alice, 'invite', $b);
        $this->client->loginUser($bob);
        $this->postJson(self::API.'leave', ['epoch' => 2]);
        self::assertResponseIsSuccessful();
        self::assertSame('interrupted', $this->poll($alice)['duel']['result']);
    }

    public function testAutomaticKrakenEntryInterruptsAnOfferButNotAnAcceptedDuel(): void
    {
        $this->clock->sleep(3595);
        [$alice] = $this->join('Alice');
        [$bob, $b] = $this->join('Bob', 150);
        [$charlie] = $this->join('Charlie', -150);
        [$dora, $d] = $this->join('Dora', -300);
        $this->order($alice, 'invite', $b);
        $id = $this->order($charlie, 'invite', $d)['duel']['id'];
        $this->order($dora, 'accept', $id);
        $this->clock->sleep(6);
        $prior = $this->poll($alice);
        self::assertSame('interrupted', $prior['duel']['result']);
        self::assertSame('fighting', $prior['kraken']['battle']['status']);
        self::assertSame('interrupted', $this->poll($bob)['duel']['result']);
        $ongoing = $this->poll($charlie);
        self::assertArrayNotHasKey('kraken', $ongoing);
        self::assertSame('fighting', $ongoing['duel']['phase']);
        self::assertArrayNotHasKey('kraken', $this->poll($dora));
        self::assertSame(2, (int) $this->db()->fetchOne('SELECT COUNT(*) FROM encounter_participant'));
        self::assertSame(0, (int) $this->db()->fetchOne("SELECT COUNT(*) FROM ledger_entry WHERE counterparty = 'sink:duel'"));
    }

    public function testAnOverfullHoldRollsBackSalvoCargoCostsAndBothReceipts(): void
    {
        [$alice, $a] = $this->join('Alice');
        [$bob, $b] = $this->join('Bob', 150);
        $id = $this->order($alice, 'invite', $b)['duel']['id'];
        $this->order($bob, 'accept', $id);
        $this->clock->sleep(6);
        $captain = $this->db()->fetchOne('SELECT captain_id FROM movement_actor WHERE id = ?', [$a]);
        $where = ['captain_id' => $captain, 'commodity_id' => 'powder', 'store' => 'hold'];
        // Force a late refusal when the ammunition debit recomputes load, after
        // both hull state and economy entries have already been written.
        $this->db()->update('captain_cargo', ['units' => 10000], $where);
        $before = $this->db()->fetchAllAssociative('SELECT * FROM captain_cargo WHERE captain_id = ? ORDER BY commodity_id', [$captain]);
        $this->order($alice, 'fire', $id, error: 'hold_full');
        self::assertSame($before, $this->db()->fetchAllAssociative('SELECT * FROM captain_cargo WHERE captain_id = ? ORDER BY commodity_id', [$captain]));
        self::assertSame(0, (int) $this->db()->fetchOne("SELECT COUNT(*) FROM ledger_entry WHERE counterparty = 'sink:duel'"));
        self::assertSame(0, (int) $this->db()->fetchOne("SELECT COUNT(*) FROM action_receipt WHERE command = 'duel_ammo'"));
        self::assertSame(2, (int) $this->db()->fetchOne('SELECT COUNT(*) FROM duel_action_receipt WHERE duel_id = ?', [$id]));
        $duel = $this->poll($alice)['duel'];
        self::assertSame([], $duel['volleys']);
        self::assertTrue($duel['canFire']);
        self::assertSame(1, $duel['revision']);
        $this->db()->update('captain_cargo', ['units' => 4], $where);
        self::assertSame(1, $this->order($alice, 'fire', $id)['opened']);
        self::assertSame([], self::getContainer()->get(LedgerAudit::class)->checkAll());
        $this->db()->executeStatement("UPDATE ledger_entry SET counterparty = 'sink:kraken' WHERE counterparty = 'sink:duel' AND asset = 'shot'");
        self::assertNotEmpty(self::getContainer()->get(LedgerAudit::class)->checkAll());
    }

    public function testActualOarsCanOpenTheRangeAndKeepWorkingAfterEscape(): void
    {
        [$alice] = $this->join('Alice', heading: 3 * M_PI_2);
        [$bob, $b] = $this->join('Bob', 495);
        $id = $this->order($alice, 'invite', $b)['duel']['id'];
        $this->order($bob, 'accept', $id);
        $this->clock->sleep(6);
        $this->client->loginUser($alice);
        $this->postJson(self::API.'intent', ['epoch' => 2, 'seq' => 1, 'headingDeg' => 270, 'sails' => 'furled', 'rowing' => true]);
        self::assertResponseIsSuccessful();
        for ($i = 0; $i < 13; ++$i) {
            $this->clock->sleep(20);
            $mine = $this->poll($alice);
            $theirs = $this->poll($bob);
            if ($mine['duel']['result']) {
                break;
            }
        }
        self::assertSame('escaped', $mine['duel']['result']);
        self::assertSame('withdrew', $theirs['duel']['result']);
        self::assertGreaterThanOrEqual(700, $mine['duel']['rangeM']);
        self::assertTrue($mine['plan']['intent']['rowing']);
        self::assertSame('furled', $theirs['duel']['opponentSails']);
        self::assertTrue($theirs['duel']['opponentRowing']);
        self::assertFalse($mine['duel']['opponentRowing']);
        self::assertSame(0, $mine['duel']['fired']);
        self::assertSame(100, $theirs['duel']['hull']);
        self::assertSame(3000, $mine['nextPollMs']);
    }

    public function testExistingVoyageCannotReceiveADuelUntilManualHelmAndNoKrakenOverlap(): void
    {
        [$alice] = $this->join('Alice');
        [$bob, $b] = $this->join('Bob', 200);
        $this->postJson(self::API.'voyage', ['epoch' => 2, 'commandId' => 'voyage-before-duel', 'waypoints' => [['x' => self::X + 2000, 'z' => self::Z]]]);
        self::assertResponseIsSuccessful();
        $this->order($alice, 'invite', $b, error: 'duel_helm');
        $this->client->loginUser($bob);
        $this->postJson(self::API.'intent', ['epoch' => 2, 'seq' => 1, 'headingDeg' => 0, 'sails' => 'furled', 'rowing' => false]);
        self::assertResponseIsSuccessful();
        self::assertSame('invited', $this->order($alice, 'invite', $b)['duel']['phase']);
        $this->clock->sleep(3600);
        foreach ([$alice, $bob] as $user) {
            $this->client->loginUser($user);
            $this->postJson(self::API.'join', self::JOIN);
            self::assertSame(3, $this->json()['epoch']);
            self::assertSame('fighting', $this->poll($user, 3)['kraken']['battle']['status']);
        }
        $this->postJson(self::API.'duel', ['epoch' => 3, 'order' => 'invite', 'commandId' => 'duel-during-kraken', 'targetId' => $this->db()->fetchOne('SELECT id FROM movement_actor WHERE user_id = ?', [$alice->getId()])]);
        self::assertSame('duel_busy', $this->errorCode());
    }

    public function testTheOpponentKeepsOnePublicRosterSlotInHeavyTraffic(): void
    {
        [$alice, $a] = $this->join('Alice');
        [$bob, $b] = $this->join('Bob', 495);
        $id = $this->order($alice, 'invite', $b)['duel']['id'];
        $this->order($bob, 'accept', $id);
        $row = $this->db()->fetchAssociative('SELECT * FROM movement_actor WHERE id = ?', [$a]);
        self::assertIsArray($row);
        unset($row['id']);
        $row['user_id'] = $row['captain_id'] = $row['duel_id'] = null;
        $row['guest_label'] = 'Sailor';
        ++$row['lease_until_ms'];
        for ($i = 0; $i < 66; ++$i) {
            $row['guest_key'] = 'sailor-'.$i;
            $this->db()->insert('movement_actor', $row);
        }
        $roster = $this->poll($alice)['roster'];
        self::assertCount(64, $roster);
        $opponent = array_column($roster, null, 'actorId')[$b];
        self::assertSame($b, $opponent['plan']['actorId']);
        self::assertSame(3, $opponent['gunPairs']);
        self::assertArrayNotHasKey('intent', $opponent['plan']);
        self::assertArrayNotHasKey('pairs', $opponent);
    }

    public function testTheOtherCrewSeesCanvasAndOarsButNeverThePrivateHelmOrder(): void
    {
        [$alice] = $this->join('Alice');
        [$bob, $b] = $this->join('Bob', 230);
        $id = $this->order($alice, 'invite', $b)['duel']['id'];
        $this->order($bob, 'accept', $id);
        $mark = ['x' => self::X + 500, 'z' => self::Z + 500];
        foreach (['full', 'reefed', 'furled'] as $seq => $sails) {
            $this->clock->sleep(1);
            $this->client->loginUser($bob);
            $this->postJson(self::API.'intent', ['epoch' => 2, 'seq' => $seq + 1, 'headingDeg' => 35, 'sails' => $sails, 'rowing' => 2 === $seq, 'stopAt' => $mark]);
            self::assertResponseIsSuccessful();
            self::assertSame('accepted', $this->json()['outcome']);
            $reply = $this->poll($alice);
            self::assertSame($sails, $reply['duel']['opponentSails']);
            self::assertSame(2 === $seq, $reply['duel']['opponentRowing']);
            $public = json_encode([$reply['duel'], $reply['roster']], JSON_THROW_ON_ERROR);
            self::assertStringNotContainsString('headingDeg', $public);
            self::assertStringNotContainsString('stopAt', $public);
            self::assertStringNotContainsString('intent', $public);
        }
    }

    public function testWithdrawingAnInviteCoolsOnlyItsSenderEvenAfterAnUnrelatedOffer(): void
    {
        [$alice, $a] = $this->join('Alice');
        [$bob, $b] = $this->join('Bob', 130);
        [$clara, $c] = $this->join('Clara', 260);
        [, $d] = $this->join('David', 390);
        $id = $this->order($alice, 'invite', $b)['duel']['id'];
        $this->order($alice, 'cancel', $id);
        $this->order($alice, 'invite', $c, error: 'duel_cooldown', tag: '-blocked');
        $this->order($clara, 'invite', $a, error: 'duel_cooldown', tag: '-blocked');
        $next = $this->order($clara, 'invite', $b)['duel']['id'];
        $this->order($clara, 'cancel', $next);
        $this->order($bob, 'invite', $a, error: 'duel_cooldown', tag: '-blocked');
        $this->order($alice, 'invite', $d, error: 'duel_cooldown', tag: '-again');
        $sent = $this->order($bob, 'invite', $d)['duel'];
        self::assertSame($d, $sent['opponentId']);
        self::assertGreaterThan($next, $sent['id']);
    }

    public function testExpiredPeerIsUnavailableEvenWithinRange(): void
    {
        [$alice] = $this->join('Alice');
        [, $b] = $this->join('Bob', 130);
        $this->db()->update('movement_actor', ['lease_until_ms' => $this->now()], ['id' => $b]);
        $this->order($alice, 'invite', $b, error: 'duel_peer');
        self::assertArrayNotHasKey('duel', $this->poll($alice));
    }

    public function testAnEarlierRequestTimeCannotBackdateAFireReceiptOrAReplacementPlan(): void
    {
        [$alice] = $this->join('Alice');
        [$bob, $b] = $this->join('Bob', 230);
        $id = $this->order($alice, 'invite', $b)['duel']['id'];
        $this->order($bob, 'accept', $id);
        $this->clock->sleep(6);
        $time = $this->order($alice, 'fire', $id)['serverTimeMs'];
        // Model a request started before the shot but waiting on a lock until afterwards.
        $this->clock = static::mockTime('@1795546802');
        self::assertLessThan($time, $this->now());
        $report = $this->poll($bob);
        self::assertSame($time, $report['serverTimeMs']);
        self::assertSame('fighting', $report['duel']['phase']);
        $this->postJson(self::API.'intent', ['epoch' => 2, 'seq' => 1, 'headingDeg' => 240, 'sails' => 'furled', 'rowing' => true]);
        self::assertResponseIsSuccessful();
        self::assertSame($time, $this->json()['serverTimeMs']);
        self::assertSame($time, $this->json()['plan']['t0']);
        $this->postJson(self::API.'join', self::JOIN);
        self::assertResponseIsSuccessful();
        $join = $this->json();
        self::assertSame($time, $join['serverTimeMs']);
        self::assertSame($time, $join['plan']['t0']);
        self::assertSame(1000, $join['nextPollMs']);
        self::assertSame($id, $join['duel']['id']);
        self::assertSame('fighting', $join['duel']['phase']);
        self::assertCount(1, $join['duel']['volleys']);
    }

    /** @return array{User,int,User,int} */
    private function rescue(): array
    {
        $this->clock->sleep(3600);
        $window = $this->now();
        [$held, $actor] = $this->join('Held');
        $this->poll($held);
        [$gunner] = $this->join('Gunner', -90);
        $this->poll($gunner);
        $this->db()->executeStatement("UPDATE encounter SET state = JSON_SET(state, '$.pass.kind', 'grab', '$.strength', 1)");
        $this->clock->sleep(17);
        $this->client->loginUser($held);
        $this->postJson(self::API.'intent', ['epoch' => 2, 'seq' => 1, 'headingDeg' => 0, 'sails' => 'furled', 'rowing' => true]);
        self::assertResponseIsSuccessful();
        $revision = $this->json()['plan']['rev'];
        $this->clock->sleep(1);
        $this->client->loginUser($gunner);
        $this->postJson(self::API.'kraken', ['epoch' => 2, 'id' => $window, 'revision' => 1, 'commandId' => 'kraken-rescue-ship', 'order' => 'fire']);
        self::assertResponseIsSuccessful();
        $this->clock->sleep(2);
        self::assertSame('victory', $this->poll($gunner)['kraken']['battle']['result']);

        return [$held, $actor, $gunner, $revision];
    }

    public function testAnInvitationTracksTheCourseRestoredByARescuersKrakenVictory(): void
    {
        [$held, $actor, $gunner, $revision] = $this->rescue();
        // The victim has missed the entire grip. Their next sync must restore
        // the plan at the contact pose and mirror it before they can accept.
        $id = $this->order($gunner, 'invite', $actor)['duel']['id'];
        $resume = $this->poll($held);
        self::assertGreaterThan($revision, $resume['plan']['rev']);
        self::assertSame('open', $resume['plan']['end']);
        self::assertSame($this->now(), $resume['plan']['t0']);
        self::assertSame('invited', $resume['duel']['phase']);
        self::assertSame('countdown', $this->order($held, 'accept', $id)['duel']['phase']);
    }

    public function testLateCommandsCannotUseALeaseThatExpiredDuringAnInvitation(): void
    {
        [$bob, $b] = $this->join('Bob', 230);
        $this->clock->sleep(40);
        [$alice] = $this->join('Alice');
        $this->order($alice, 'invite', $b);
        $this->clock->sleep(10);
        self::assertSame('disconnected', $this->poll($alice)['duel']['result']);

        // Requests started two seconds before the locked result reached the lease boundary.
        $this->clock = static::mockTime('@1795546848');
        $this->client->loginUser($bob);
        foreach ([
            ['dock/gn-3174742', []],
            ['anchor/down', []],
            ['voyage', ['commandId' => 'start-a-late-route', 'waypoints' => [['x' => self::X + 2000, 'z' => self::Z]]]],
            ['voyage', ['commandId' => 'cancel-a-late-route', 'cancel' => true]],
        ] as [$path, $fields]) {
            $this->postJson(self::API.$path, ['epoch' => 2] + $fields);
            self::assertSame('lease_expired', $this->errorCode(), $path);
        }
        foreach (['cast', 'haul'] as $side) {
            $this->postJson('/api/v1/markets/gn-3174742', ['epoch' => 2, 'commodity' => 'fresh-fish', 'units' => 1, 'side' => $side, 'commandId' => 'late-fishing-order-'.$side]);
            self::assertSame('helm_required', $this->errorCode(), $side);
        }
        self::assertSame(1795546850000, (int) $this->db()->fetchOne('SELECT lease_until_ms FROM movement_actor WHERE id = ?', [$b]));
        self::assertNull($this->db()->fetchOne('SELECT cast_ms FROM movement_actor WHERE id = ?', [$b]));
    }

    public function testTollAndLeaveUseTheLatestDuelInstant(): void
    {
        [$bob, $b] = $this->join('Bob', 230);
        [$alice] = $this->join('Alice');
        $this->clock->sleep(3.125);
        $time = $this->order($alice, 'invite', $b)['serverTimeMs'];
        $this->clock = static::mockTime('@1795546801');
        $id = (int) $this->db()->fetchOne('SELECT captain_id FROM movement_actor WHERE id = ?', [$b]);
        $movement = self::getContainer()->get(\App\Movement\MovementService::class);
        $position = $this->db()->transactional(static fn () => $movement->tollPosition($id, 2));
        self::assertNotNull($position);
        self::assertSame($time, (int) $position[1]->format('Uv'));
        $this->client->loginUser($bob);
        $this->postJson(self::API.'leave', ['epoch' => 2]);
        self::assertResponseIsSuccessful();
        self::assertSame($time, $this->json()['serverTimeMs']);
        self::assertSame($time, (int) $this->db()->fetchOne('SELECT lease_until_ms FROM movement_actor WHERE id = ?', [$b]));
    }

    public function testCastUsesUpdatedBoatSpeedAndCommitsAtTheDuelInstant(): void
    {
        [$bob, $b] = $this->join('Bob', -186846 - self::X, z: 802618);
        $this->postJson(self::API.'intent', ['epoch' => 2, 'seq' => 1, 'headingDeg' => 0, 'sails' => 'furled', 'rowing' => true]);
        self::assertResponseIsSuccessful();
        [$alice] = $this->join('Alice', -186616 - self::X, z: 802618);
        $this->clock->sleep(15.125);
        $time = $this->order($alice, 'invite', $b)['serverTimeMs'];
        // At request entry the boat is still at rest. By the time the invite is
        // visible the oars have brought it up to trolling speed.
        $this->clock = static::mockTime('@1795546800');
        $this->client->loginUser($bob);
        $this->postJson('/api/v1/markets/gn-3174742', ['epoch' => 2, 'commodity' => 'fresh-fish', 'units' => 1, 'side' => 'cast', 'commandId' => 'cast-after-a-signal']);
        self::assertResponseIsSuccessful();
        self::assertSame($time, $this->json()['receipt']['appliedAtMs']);
        self::assertSame($time, (int) $this->db()->fetchOne('SELECT cast_ms FROM movement_actor WHERE id = ?', [$b]));
    }

    public function testARescuedCaptainRejoinsOnTheNewerInvitationClock(): void
    {
        [$held, $actor, $gunner] = $this->rescue();
        $this->clock->sleep(3.125);
        $time = $this->order($gunner, 'invite', $actor)['serverTimeMs'];
        $this->clock = static::mockTime('@1795550418');
        $this->client->loginUser($held);
        $this->postJson(self::API.'join', self::JOIN);
        self::assertResponseIsSuccessful();
        $join = $this->json();
        self::assertSame('invited', $join['duel']['phase']);
        self::assertSame($time, $join['serverTimeMs']);
        self::assertSame($time, $join['plan']['t0']);
        self::assertSame($time + 50000, $join['leaseUntilMs']);
        $saved = self::getContainer()->get(DuelStore::class)->view($join['duel']['id']);
        self::assertNotNull($saved);
        self::assertSame($time, $saved->defender->plan->t0);
        self::assertSame($time, $saved->throughMs);
        self::assertSame($join['leaseUntilMs'], $saved->defender->leaseMs);
    }

    public function testAnIntentWaitsForALaterKrakenReleaseAndRenewsFromThere(): void
    {
        [$held] = $this->rescue();
        $time = (int) $this->db()->fetchOne("SELECT JSON_VALUE(state, '$.lastEventMs') FROM encounter");
        $this->clock = static::mockTime('@1795550417');
        self::assertGreaterThan($this->now(), $time);
        $this->client->loginUser($held);
        $this->postJson(self::API.'intent', ['epoch' => 2, 'seq' => 2, 'headingDeg' => 0, 'sails' => 'furled', 'rowing' => true]);
        self::assertResponseIsSuccessful();
        $intent = $this->json();
        self::assertSame($time, $intent['serverTimeMs']);
        self::assertSame($time, $intent['plan']['t0']);
        self::assertSame($time + 50000, $intent['leaseUntilMs']);
    }

    public function testOnlyACallersOwnSuspensionIsDisclosedEvenOnReplay(): void
    {
        [$alice, $a] = $this->join('Alice');
        [$bob, $b] = $this->join('Bob', 230);
        $this->order($alice, 'invite', $b);
        $this->db()->executeStatement('UPDATE user_account SET suspended_at = UTC_TIMESTAMP() WHERE id = ?', [$alice->getId()]);
        $this->order($bob, 'invite', $a, error: 'duel_peer');
        $captain = (int) $this->db()->fetchOne('SELECT captain_id FROM movement_actor WHERE id = ?', [$a]);
        $actor = \App\Movement\Actor::captain((int) $alice->getId(), $captain);
        try {
            self::getContainer()->get(\App\Duel\Orders::class)->submit($actor, [
                'order' => 'invite', 'commandId' => 'duel-action-test-invite-1', 'epoch' => 2, 'targetId' => $b,
            ]);
            self::fail('A suspended account replayed a duel command.');
        } catch (\App\Economy\CommandAborted $e) {
            self::assertSame('account_suspended', $e->errorCode);
            self::assertSame(403, $e->status);
        }
    }

    public function testAKrakenReleaseCannotRenewAnAlreadyExpiredHelmOrderOrHeartbeat(): void
    {
        [$held, $actor] = $this->rescue();
        $time = (int) $this->db()->fetchOne("SELECT JSON_VALUE(state, '$.lastEventMs') FROM encounter");
        $this->clock = static::mockTime('@1795550417');
        $this->db()->update('movement_actor', ['lease_until_ms' => $time], ['id' => $actor]);
        $this->client->loginUser($held);
        foreach ([
            ['anchor/down', []],
            ['intent', ['seq' => 2, 'headingDeg' => 0, 'sails' => 'furled', 'rowing' => true]],
            ['sync', []],
        ] as [$path, $fields]) {
            $this->postJson(self::API.$path, ['epoch' => 2] + $fields);
            self::assertSame('lease_expired', $this->errorCode(), $path);
        }
        self::assertSame($time, (int) $this->db()->fetchOne('SELECT lease_until_ms FROM movement_actor WHERE id = ?', [$actor]));
        $this->postJson(self::API.'join', self::JOIN);
        self::assertResponseIsSuccessful();
        $join = $this->json();
        self::assertSame($time, $join['serverTimeMs']);
        self::assertSame($time, $join['plan']['t0']);
        self::assertGreaterThan($time, $join['plan']['endMs']);
        self::assertSame($time + 50000, $join['leaseUntilMs']);
    }
}
