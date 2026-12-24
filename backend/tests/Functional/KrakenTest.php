<?php

declare(strict_types=1);

namespace App\Tests\Functional;

use App\Economy\Effects;
use App\Economy\LedgerAudit;
use App\Entity\User;
use App\Kraken\Encounter;
use App\Kraken\EncounterStore;
use App\Kraken\Orders;
use App\Kraken\Schedule;
use App\Movement\MovementService;
use App\Movement\Pose;
use App\Tests\KrakenFleet;
use Symfony\Component\Clock\ClockInterface;
use Symfony\Component\Clock\Test\ClockSensitiveTrait;

/** @phpstan-import-type Window from Schedule */
final class KrakenTest extends WebCase
{
    use ClockSensitiveTrait;

    private const API = '/api/v1/movement/';
    private const JOIN = ['sceneId' => 'sea:mediterranean', 'hullId' => 'hero-merchant'];
    private ClockInterface $clock;
    /** @var Window */
    private array $window;

    protected function setUp(): void
    {
        parent::setUp();
        $this->window = self::getContainer()->get(Schedule::class)->window(62345);
        $this->clock = static::mockTime('@'.intdiv($this->window['startsMs'], 1000));
    }

    private function join(string $name, int $dx = 0, int $pairs = 4): User
    {
        $user = $this->user($name);
        $pose = new Pose($this->window['x'] + $dx, $this->window['z'], 0, 0);
        KrakenFleet::outfit($this->db(), (int) $user->getId(), $pose, (int) $this->clock->now()->format('Uv'), $pairs);
        $this->client->loginUser($user);
        $this->postJson(self::API.'join', self::JOIN);
        self::assertResponseIsSuccessful();
        self::assertSame(2, $this->json()['epoch']);

        return $user;
    }

    /** @return array<string,mixed> */
    private function poll(int $epoch = 2): array
    {
        $this->postJson(self::API.'sync', ['epoch' => $epoch]);
        self::assertResponseIsSuccessful();

        return $this->json();
    }

    /** @return array<string,mixed> */
    private function command(string $order = 'fire', int $revision = 1): array
    {
        return ['epoch' => 2, 'id' => $this->window['startsMs'], 'revision' => $revision, 'commandId' => 'kraken-order-trial-'.$revision, 'order' => $order];
    }

    /** The chart keeps the Kraken this captain can still hunt. */
    private function assertOnlyTheOtherKraken(): void
    {
        $sync = $this->poll();
        self::assertNotSame($this->window['name'], $sync['kraken']['window']['name']);
        self::assertSame(['window'], array_keys($sync['kraken']));
    }

    public function testBothKrakenAreOnTheChartAndOnlyTheNearOneQuickensThePoll(): void
    {
        $this->join('Lookout', -1500);
        $near = $this->poll();
        self::assertSame($this->window, $near['kraken']['window']);
        self::assertCount(1, $near['kraken']['others']);
        self::assertSame(3000, $near['nextPollMs']);
        $this->join('Coaster', -60000);
        $far = $this->poll();
        self::assertSame($near['kraken'], $far['kraken']);
        self::assertSame(6000, $far['nextPollMs']);
    }

    public function testABeatenKrakenRisesAfterHisRestForNewCaptainsAndStillOwesTheFirstCrew(): void
    {
        $winner = $this->join('Winner');
        $this->poll();
        $this->db()->executeStatement("UPDATE encounter SET state = JSON_SET(state, '$.strength', 4)");
        $this->clock->sleep(5);
        $this->postJson(self::API.'kraken', $this->command());
        self::assertResponseIsSuccessful();
        // The crew wins with the tab closed. Nobody has collected the prize when the next crew arrives.
        $this->clock->sleep(3);
        $restMs = self::getContainer()->get(Schedule::class)->rules['restMs'];
        $now = (int) $this->clock->now()->format('Uv');
        $fight = $this->db()->transactional(function () use ($now): Encounter {
            $store = self::getContainer()->get(EncounterStore::class);
            $fight = $store->lock($this->window['startsMs']);
            self::assertNotNull($fight);
            $fight->advance(self::getContainer()->get(Schedule::class), $now);
            $store->save($fight);

            return $fight;
        });
        self::assertSame('victory', $fight->result);
        $this->join('Early');
        $this->assertOnlyTheOtherKraken();
        $this->clock->sleep(($restMs + 1000) / 1000);
        $this->join('Next', 80);
        $next = $this->poll()['kraken']['battle'];
        self::assertSame('', $next['result']);
        self::assertSame($this->window['startsMs'], $next['id']);
        self::assertCount(1, $next['ships']);
        self::assertSame(182, $next['strength']);
        // The first captain comes back, sees no old battle and is paid on the first poll.
        $this->client->loginUser($winner);
        $this->postJson(self::API.'join', self::JOIN);
        $this->poll($this->json()['epoch']);
        self::assertSame(1, (int) $this->db()->fetchOne("SELECT COUNT(*) FROM action_receipt WHERE command = 'kraken_prize'"));
        self::assertSame([], self::getContainer()->get(LedgerAudit::class)->checkAll());
    }

    public function testAWinnerWhoComesBackAfterTheHuntIsOverIsStillPaid(): void
    {
        $this->join('Winner');
        $this->poll();
        $this->db()->executeStatement("UPDATE encounter SET state = JSON_SET(state, '$.strength', 4)");
        $this->clock->sleep(5);
        $this->postJson(self::API.'kraken', $this->command());
        self::assertResponseIsSuccessful();
        $this->clock->sleep(3);
        $this->db()->transactional(function (): void {
            $store = self::getContainer()->get(EncounterStore::class);
            $fight = $store->lock($this->window['startsMs']);
            self::assertNotNull($fight);
            $fight->advance(self::getContainer()->get(Schedule::class), (int) $this->clock->now()->format('Uv'));
            $store->save($fight);
        });
        self::assertSame(1, (int) $this->db()->fetchOne('SELECT COUNT(*) FROM encounter_settlement WHERE paid_ms IS NULL'));

        $this->clock->sleep(self::getContainer()->get(Schedule::class)->rules['periodMs'] / 1000 + 300);
        $this->postJson(self::API.'join', self::JOIN);
        $epoch = $this->json()['epoch'];
        $this->poll($epoch);
        self::assertSame(0, (int) $this->db()->fetchOne('SELECT COUNT(*) FROM encounter_settlement WHERE paid_ms IS NULL'));
        $this->poll($epoch);
        self::assertSame(1, (int) $this->db()->fetchOne("SELECT COUNT(*) FROM action_receipt WHERE command = 'kraken_prize'"));
        self::assertSame([], self::getContainer()->get(LedgerAudit::class)->checkAll());
    }

    public function testAWinnerWhoComesBackIntoTheNextHuntIsPaidBeforeIt(): void
    {
        $this->join('Winner');
        $this->poll();
        $this->db()->executeStatement("UPDATE encounter SET state = JSON_SET(state, '$.strength', 4)");
        $this->clock->sleep(5);
        $this->postJson(self::API.'kraken', $this->command());
        self::assertResponseIsSuccessful();
        $this->clock->sleep(3);
        $schedule = self::getContainer()->get(Schedule::class);
        $this->db()->transactional(function () use ($schedule): void {
            $store = self::getContainer()->get(EncounterStore::class);
            $fight = $store->lock($this->window['startsMs']);
            self::assertNotNull($fight);
            $fight->advance($schedule, (int) $this->clock->now()->format('Uv'));
            $store->save($fight);
        });
        // Two periods later the Kraken is back in the same waters.
        $this->clock->sleep(2 * $schedule->rules['periodMs'] / 1000);
        $this->postJson(self::API.'join', self::JOIN);
        $sync = $this->poll($this->json()['epoch']);
        self::assertSame('', $sync['kraken']['battle']['result'], 'The first poll is already in the new hunt.');
        self::assertSame(1000, $sync['nextPollMs']);
        self::assertSame(1, (int) $this->db()->fetchOne("SELECT COUNT(*) FROM action_receipt WHERE command = 'kraken_prize'"));
        self::assertSame([], self::getContainer()->get(LedgerAudit::class)->checkAll());
    }

    public function testAuthenticatedOrderPaysForOneBundleUnderRetryAndReload(): void
    {
        $this->join('Gunners');
        $sync = $this->poll();
        self::assertSame(1000, $sync['nextPollMs']);
        self::assertSame(4, $sync['kraken']['battle']['pairs']);
        self::assertSame(45, $sync['sea']['loadPermille']);
        self::assertSame(0, (int) $this->db()->fetchOne("SELECT COUNT(*) FROM action_receipt WHERE command = 'kraken_ammo'"));
        $this->clock->sleep(4);
        $fire = $this->command();
        $this->postJson(self::API.'kraken', $fire + ['damage' => 10000]);
        self::assertSame('validation_failed', $this->errorCode());
        $this->postJson(self::API.'kraken', $fire);
        self::assertResponseIsSuccessful();
        $first = $this->json();
        self::assertSame(1, $first['opened']);
        self::assertSame(7, $first['battle']['reserve']);
        self::assertSame(182, $first['battle']['strength']);
        $this->postJson(self::API.'kraken', $fire);
        self::assertSame($first, $this->json());
        $this->postJson(self::API.'kraken', [...$fire, 'order' => 'repair']);
        self::assertSame('idempotency_conflict', $this->errorCode());
        $this->postJson(self::API.'kraken', [...$fire, 'commandId' => 'kraken-stale-order']);
        self::assertSame('encounter_stale', $this->errorCode());
        $this->clock->sleep(1);
        $this->postJson(self::API.'join', self::JOIN);
        self::assertSame(3, $this->json()['epoch']);
        $sync = $this->poll(3);
        self::assertSame(168, $sync['kraken']['battle']['strength']);
        self::assertSame(7, $sync['kraken']['battle']['reserve']);
        self::assertSame(3, $sync['kraken']['battle']['pairs']);
        self::assertSame(44, $sync['sea']['loadPermille']);
        self::assertSame([1440, 1080], array_map('intval', $this->db()->fetchFirstColumn('SELECT cost_minor FROM captain_cargo ORDER BY commodity_id')));
        $this->postJson(self::API.'kraken', $fire);
        self::assertSame('superseded', $this->errorCode());
        $this->postJson(self::API.'kraken', [...$this->command('fire', 2), 'epoch' => 3]);
        self::assertSame('order_unavailable', $this->errorCode());
        self::assertSame(1, (int) $this->db()->fetchOne('SELECT COUNT(*) FROM encounter_action_receipt'));
        self::assertSame([], self::getContainer()->get(LedgerAudit::class)->checkAll());
    }

    public function testOrdersRequireMembershipEpochAndTheRealHold(): void
    {
        $this->postJson(self::API.'kraken', $this->command());
        self::assertResponseStatusCodeSame(401);
        $this->join('No powder', pairs: 0);
        $this->poll();
        $this->clock->sleep(4);
        $this->postJson(self::API.'kraken', $this->command());
        self::assertSame('order_unavailable', $this->errorCode());
        $this->join('Observer', 900);
        self::assertArrayNotHasKey('battle', $this->poll()['kraken']);
        $this->postJson(self::API.'kraken', $this->command());
        self::assertSame('encounter_closed', $this->errorCode());
        self::assertSame(0, (int) $this->db()->fetchOne('SELECT COUNT(*) FROM encounter_action_receipt'));
        self::assertSame([], self::getContainer()->get(LedgerAudit::class)->checkAll());
    }

    public function testAHeldLeaseCannotBeginAnOfflineVoyageAndDamageIsRecordedBeforeAChangedPlan(): void
    {
        $this->join('Vigilant');
        $this->poll();
        $this->postJson(self::API.'leave', ['epoch' => 2]);
        self::assertSame('offline_encounter', $this->errorCode());
        $this->postJson(self::API.'voyage', ['epoch' => 2, 'commandId' => 'kraken-begin-route', 'waypoints' => [['x' => $this->window['x'] + 3000, 'z' => $this->window['z']]]]);
        self::assertSame('offline_encounter', $this->errorCode());
        $this->clock->sleep(17.449);
        self::assertSame(100, $this->poll()['kraken']['battle']['hull']);
        $this->clock->sleep(0.001);
        $this->postJson(self::API.'intent', ['epoch' => 2, 'seq' => 1, 'headingDeg' => 0, 'sails' => 'furled', 'rowing' => true]);
        self::assertResponseIsSuccessful();
        $this->postJson(self::API.'kraken', $this->command('brace'));
        self::assertSame('order_unavailable', $this->errorCode());
        $this->clock->sleep(2);
        self::assertSame(75, $this->poll()['kraken']['battle']['hull']);
        $this->clock->sleep(60);
        $this->postJson(self::API.'join', self::JOIN);
        $battle = $this->poll(3)['kraken']['battle'];
        self::assertSame('withdrawn', $battle['status']);
        self::assertSame('abandoned', $battle['result']);
        self::assertSame(0, $battle['shareMinor']);
    }

    public function testOfflineVoyageThroughTheGroundNeverJoinsEvenWhenObserved(): void
    {
        $this->join('Unattended', -950);
        $captain = (int) $this->db()->fetchOne('SELECT captain_id FROM movement_actor');
        $this->postJson(self::API.'voyage', ['epoch' => 2, 'commandId' => 'kraken-offline-route', 'waypoints' => [['x' => $this->window['x'], 'z' => $this->window['z']]]]);
        self::assertResponseIsSuccessful();
        $this->postJson(self::API.'leave', ['epoch' => 2]);
        self::assertResponseIsSuccessful();
        $this->clock->sleep(600);
        $seen = self::getContainer()->get(MovementService::class)->fleet([$captain])[$captain];
        self::assertFalse($seen['live']);
        self::assertLessThan(720, hypot($seen['x'] - $this->window['x'], $seen['z'] - $this->window['z']));
        $this->join('Bystander', 900);
        $report = $this->poll();
        self::assertSame($this->window, $report['kraken']['window']);
        self::assertTrue($report['roster'][0]['away']);
        self::assertSame(0, (int) $this->db()->fetchOne('SELECT COUNT(*) FROM encounter'));
    }

    public function testTheClaimAndPurseSettleExactlyOnceEvenWhenTheLastPollIsRetried(): void
    {
        $first = $this->join('Falcon');
        $this->poll();
        $gunner = $this->join('Kite', -75);
        self::assertCount(2, $this->poll()['kraken']['battle']['ships']);
        $this->db()->executeStatement("UPDATE encounter SET state = JSON_SET(state, '$.strength', 4)");
        $this->clock->sleep(5);
        $this->postJson(self::API.'kraken', $this->command());
        self::assertResponseIsSuccessful();
        $this->clock->sleep(2);
        $battle = $this->poll()['kraken']['battle'];
        self::assertSame('victory', $battle['result']);
        self::assertSame(7500, $battle['shareMinor']);
        $captain = (int) $this->db()->fetchOne('SELECT captain_id FROM movement_actor WHERE user_id = ?', [$gunner->getId()]);
        $this->client->request('GET', '/account/captains/'.$captain);
        self::assertResponseIsSuccessful();
        self::assertSelectorTextContains('[aria-labelledby="cd-log-h"]', 'Opened a powder keg and a crate of round shot for the Kraken hunt');
        self::assertSelectorTextContains('[aria-labelledby="cd-log-h"]', 'Received a share of the Kraken prize');
        self::assertSelectorTextContains('[aria-labelledby="cd-log-h"]', '+75.00 silver');
        $this->client->loginUser($first);
        self::assertSame(7500, $this->poll()['kraken']['battle']['shareMinor']);
        self::getContainer()->get(Orders::class)->settle($battle['id']);
        self::assertSame([11740, 11740], array_map('intval', $this->db()->fetchFirstColumn('SELECT purse_minor FROM captain')));
        self::assertSame(2, (int) $this->db()->fetchOne('SELECT COUNT(*) FROM encounter_settlement WHERE paid_ms IS NOT NULL'));
        self::assertSame(2, (int) $this->db()->fetchOne("SELECT COUNT(*) FROM action_receipt WHERE command = 'kraken_prize'"));
        self::assertSame([], self::getContainer()->get(LedgerAudit::class)->checkAll());
        $this->join('Lookout', -1500);
        $this->assertOnlyTheOtherKraken();
        self::assertSame(1, self::getContainer()->get(Orders::class)->cleanup($this->window['endsMs'] + 91 * 86400000));
        self::assertSame(0, (int) $this->db()->fetchOne('SELECT COUNT(*) FROM encounter_participant'));
        self::assertSame([], self::getContainer()->get(LedgerAudit::class)->checkAll());
    }

    public function testANewCrewCanHuntAfterAPasserbyEscapesButTheSameCaptainCannotReset(): void
    {
        $passer = $this->join('Passer', 719);
        $first = $this->poll()['kraken']['battle'];
        $this->postJson(self::API.'intent', ['epoch' => 2, 'seq' => 1, 'headingDeg' => 90, 'sails' => 'furled', 'rowing' => true]);
        self::assertResponseIsSuccessful();
        $this->clock->sleep(15);
        $escaped = $this->poll();
        self::assertSame('withdrawn', $escaped['kraken']['battle']['status']);
        self::assertSame('abandoned', $escaped['kraken']['battle']['result']);
        self::assertNull($this->db()->fetchOne('SELECT encounter_ms FROM movement_actor'));
        $this->assertOnlyTheOtherKraken();

        $this->join('Relief');
        $another = $this->poll()['kraken']['battle'];
        self::assertSame($first['id'], $another['id']);
        self::assertGreaterThan($escaped['kraken']['battle']['cursor'], $another['cursor']);
        self::assertGreaterThan($first['startMs'], $another['startMs']);
        self::assertSame('', $another['result']);
        self::assertCount(1, $another['ships']);
        self::assertSame([1, 2], array_map('intval', $this->db()->fetchFirstColumn('SELECT attempt FROM encounter_participant ORDER BY attempt')));
        $this->clock->sleep(4);
        $this->postJson(self::API.'kraken', $this->command());
        self::assertResponseIsSuccessful();
        $this->client->loginUser($passer);
        $this->db()->executeStatement("UPDATE movement_actor SET plan = JSON_SET(plan, '$.start.x', CAST(? AS SIGNED), '$.legs', JSON_ARRAY()) WHERE user_id = ?", [$this->window['x'], $passer->getId()]);
        $this->assertOnlyTheOtherKraken();
        $this->postJson(self::API.'kraken', $this->command());
        self::assertSame('encounter_closed', $this->errorCode());
    }

    public function testASecondCaptainResolvesTheGripOnceAndOrdersCannotMoveTheHeldHull(): void
    {
        $target = $this->join('Grappled');
        $this->poll();
        $this->join('Rescuer', -90);
        $this->poll();
        $this->db()->executeStatement("UPDATE encounter SET state = JSON_SET(state, '$.pass.kind', 'grab')");
        $this->clock->sleep(18);
        $this->poll();
        $this->client->loginUser($target);
        $held = $this->poll();
        self::assertSame('grip', $held['plan']['end']);
        self::assertSame($held['kraken']['battle']['gripMs'], $held['plan']['endMs']);
        $this->clock->sleep(1);
        self::assertSame($held['plan'], $this->poll()['plan']);
        $this->postJson(self::API.'intent', ['epoch' => 2, 'seq' => 1, 'headingDeg' => 90, 'sails' => 'full', 'rowing' => false]);
        self::assertResponseIsSuccessful();
        $attempt = $this->json()['plan'];
        self::assertSame($held['plan']['start'], $attempt['start']);
        self::assertSame($held['plan']['endMs'], $attempt['endMs']);
        $this->clock->sleep(1);
        self::assertSame($attempt, $this->poll()['plan']);
        $this->clock->sleep(3);
        $free = $this->poll()['plan'];
        self::assertSame('open', $free['end']);
        self::assertSame($attempt['start']['x'], $free['start']['x']);
    }

    public function testAnotherCrewsBroadsideReleasesTheHelmInTheFirstReply(): void
    {
        $this->rescue(false);
    }

    public function testVictoryWhileTheOwnerMissedTheGripResumesAtTheImpactPose(): void
    {
        $this->rescue(true);
    }

    private function rescue(bool $victory): void
    {
        $victim = $this->join('Held');
        $this->poll();
        $gunner = $this->join('Gunner', -90);
        $this->poll();
        $this->db()->executeStatement("UPDATE encounter SET state = JSON_SET(state, '$.pass.kind', 'grab', '$.strength', CAST(? AS SIGNED))", [$victory ? 1 : 182]);
        $this->clock->sleep(17);
        $this->client->loginUser($victim);
        $this->postJson(self::API.'intent', ['epoch' => 2, 'seq' => 1, 'headingDeg' => 0, 'sails' => 'furled', 'rowing' => true]);
        self::assertResponseIsSuccessful();
        $actor = $this->json()['plan']['actorId'];
        $this->clock->sleep(1);
        if (!$victory) {
            self::assertSame('grip', $this->poll()['plan']['end']);
        }
        $this->client->loginUser($gunner);
        $this->postJson(self::API.'kraken', $this->command());
        self::assertResponseIsSuccessful();
        $contact = (float) $this->db()->fetchOne("SELECT JSON_VALUE(state, '$.plan.start.z') FROM encounter_participant WHERE actor_id = ?", [$actor]);
        self::assertGreaterThan($this->window['z'], $contact);
        $this->clock->sleep(2);
        self::assertSame($victory ? 'victory' : '', $this->poll()['kraken']['battle']['result']);
        $this->client->loginUser($victim);
        $sync = $this->poll();
        $plan = $sync['plan'];
        self::assertSame(0, $sync['kraken']['battle']['gripMs']);
        self::assertSame('open', $plan['end']);
        self::assertTrue($plan['intent']['rowing']);
        self::assertSame($sync['serverTimeMs'], $plan['t0']);
        self::assertEqualsWithDelta($contact, $plan['start']['z'], .001);
        self::assertSame($plan['rev'], (int) $this->db()->fetchOne("SELECT JSON_VALUE(state, '$.plan.rev') FROM encounter_participant WHERE actor_id = ?", [$actor]));
        $this->clock->sleep(1);
        self::assertSame($plan, $this->poll()['plan']);
    }

    public function testDefeatedCaptainSeesTheOriginalResultEvenIfTheNextCrewIsAlreadyHunting(): void
    {
        $first = $this->join('First');
        $this->db()->update('captain_ship_item', ['hull_damage' => 24, 'condition_revision' => 1], ['item_id' => 'hero-merchant']);
        $joined = $this->poll();
        $attempt = $joined['kraken']['battle'];
        self::assertSame(76, $joined['sea']['condition']['hull']);
        self::assertSame(100, $attempt['hull']);
        $this->db()->executeStatement("UPDATE encounter_participant SET state = JSON_SET(state, '$.hull', 1)");
        $this->clock->sleep(18);
        $this->join('Next', -80);
        $next = $this->poll()['kraken']['battle'];
        self::assertSame('', $next['result']);
        $this->client->loginUser($first);
        $after = $this->poll();
        self::assertSame($joined['sea']['condition'], $after['sea']['condition']);
        $last = $after['kraken']['battle'];
        self::assertSame('defeat', $last['result']);
        self::assertSame('sunk', $last['status']);
        self::assertSame($attempt['startMs'], $last['startMs']);
        self::assertLessThan($next['cursor'], $last['cursor']);
        self::assertCount(1, $last['ships']);
        self::assertSame($attempt['ships'][0]['actorId'], $last['ships'][0]['actorId']);
    }

    public function testFixedContactKeepsOnePlanUntilTheDiveAndReleasesWithoutAHelmOrder(): void
    {
        $this->join('Bow');
        $this->poll();
        $this->db()->executeStatement("UPDATE encounter SET state = JSON_SET(state, '$.pass.x', CAST(? AS SIGNED), '$.pass.z', CAST(? AS SIGNED))", [$this->window['x'], $this->window['z'] + 42]);
        $this->postJson(self::API.'intent', ['epoch' => 2, 'seq' => 1, 'headingDeg' => 0, 'sails' => 'furled', 'rowing' => true]);
        self::assertResponseIsSuccessful();
        $contact = $this->json()['plan'];
        self::assertSame('contact', $contact['end']);
        self::assertGreaterThan($contact['t0'] + 1000, $contact['endMs']);
        self::assertLessThan($contact['t0'] + 12000, $contact['endMs']);
        foreach ([1, 1, 5, 6, 6, 4] as $step) {
            $this->clock->sleep($step);
            self::assertSame($contact, $this->poll()['plan']);
        }
        $this->clock->sleep(1);
        $released = $this->poll()['plan'];
        self::assertSame('open', $released['end']);
        self::assertSame($contact['rev'] + 1, $released['rev']);
        self::assertTrue($released['intent']['rowing']);
    }

    public function testTheFirstPollAccountsForAnAlreadyPresentShipThatHasNotSyncedYet(): void
    {
        $other = $this->join('Leeward');
        $this->join('Windward', -34);
        $pass = $this->poll()['kraken']['battle']['pass'];
        self::assertEqualsWithDelta($this->window['x'] - 76, $pass['x'], 0.001);
        $this->client->loginUser($other);
        $reply = $this->poll();
        self::assertSame($pass, $reply['kraken']['battle']['pass']);
        self::assertCount(2, $reply['kraken']['battle']['ships']);
    }

    public function testGuestAndMalformedOrdersLeaveBothTheHoldAndTheHuntAlone(): void
    {
        $this->postJson('/api/v1/auth/guest', []);
        self::assertResponseStatusCodeSame(201);
        $this->postJson(self::API.'kraken', $this->command());
        self::assertResponseStatusCodeSame(403);
        self::assertSame('registered_only', $this->errorCode());
        $this->join('Watchkeeper');
        foreach (['{', '34', 'null', '[]'] as $body) {
            $this->client->request('POST', self::API.'kraken', server: ['CONTENT_TYPE' => 'application/json'], content: $body);
            self::assertResponseStatusCodeSame(422);
            self::assertSame('validation_failed', $this->errorCode());
        }
        self::assertSame(0, (int) $this->db()->fetchOne('SELECT COUNT(*) FROM encounter'));
        self::assertSame(0, (int) $this->db()->fetchOne('SELECT COUNT(*) FROM encounter_action_receipt'));
    }

    public function testWeighAnchorRegistersTheNewPlanBeforeAFirstShot(): void
    {
        $this->join('Seabird');
        $this->db()->executeStatement('UPDATE movement_actor SET anchored = 1');
        $this->poll();
        $this->clock->sleep(4);
        $this->postJson(self::API.'anchor/up', ['epoch' => 2]);
        self::assertResponseIsSuccessful();
        $this->postJson(self::API.'kraken', $this->command());
        self::assertResponseIsSuccessful();
        self::assertSame(1, $this->json()['opened']);
    }

    public function testBlockedPrizesCannotStarveALaterPayableClaim(): void
    {
        $this->join('Full purse');
        $this->join('Room left', -80);
        $db = $this->db();
        $actors = $db->fetchFirstColumn('SELECT id FROM movement_actor ORDER BY id');
        $db->executeStatement('UPDATE captain SET purse_minor = ? ORDER BY id LIMIT 1', [Effects::MAX_BALANCE]);
        $now = $this->window['startsMs'];
        foreach (range(1, 5) as $i) {
            $key = ['starts_ms' => $now - (6 - $i) * 28800000];
            $db->insert('encounter', $key + ['ends_ms' => $now - 100, 'resolved_ms' => $now - 100, 'state' => '{}']);
            $key['actor_id'] = $actors[(int) (5 === $i)];
            $db->insert('encounter_participant', $key + ['state' => '{}', 'attempt' => 1]);
            $db->insert('encounter_settlement', $key + ['share_minor' => 1200, 'status' => 'fighting']);
        }
        $orders = self::getContainer()->get(Orders::class);
        $orders->cleanup($now);
        self::assertSame(4, (int) $db->fetchOne('SELECT COUNT(*) FROM encounter_settlement WHERE paid_ms IS NULL'));
        self::assertSame(1, (int) $db->fetchOne("SELECT COUNT(*) FROM action_receipt WHERE command = 'kraken_prize'"));
        $db->executeStatement('UPDATE captain SET purse_minor = 0 ORDER BY id LIMIT 1');
        $orders->cleanup($now);
        self::assertSame(0, (int) $db->fetchOne('SELECT COUNT(*) FROM encounter_settlement WHERE paid_ms IS NULL'));
    }
}
