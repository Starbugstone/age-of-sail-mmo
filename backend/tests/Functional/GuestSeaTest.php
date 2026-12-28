<?php

declare(strict_types=1);

namespace App\Tests\Functional;

use App\Audit\AuditType;
use App\Controller\Admin\WorldController;
use App\Entity\User;
use App\Guest\GuestIdentity;
use App\Guest\GuestSession;
use App\Http\RateLimits;
use App\Movement\Actor;
use App\Movement\MovementData;
use App\Movement\Plan;
use App\Settings\GameSettings;
use App\Tests\Unit\Movement\MovementFixtures;
use Symfony\Component\BrowserKit\Cookie;
use Symfony\Component\Clock\ClockInterface;
use Symfony\Component\Clock\Test\ClockSensitiveTrait;
use Symfony\Component\HttpFoundation\Session\SessionFactoryInterface;
use Symfony\Component\HttpKernel\Exception\TooManyRequestsHttpException;

/** Guests on the shared sea (docs/movement-sync.md#guests). */
final class GuestSeaTest extends WebCase
{
    use ClockSensitiveTrait;

    private const T0 = 1797163200000;
    private const JOIN = ['sceneId' => 'sea:mediterranean', 'hullId' => 'hero-merchant'];

    private ClockInterface $clock;

    protected function setUp(): void
    {
        parent::setUp();
        $this->clock = static::mockTime('2026-12-13 12:00:00 UTC');
    }

    public function testSleepingGuestStopsOnThePlannedTrackEvenAcrossLeaseExpiry(): void
    {
        $guest = $this->startGuest();
        $ship = $this->joinAs($guest);
        $order = ['epoch' => $ship['epoch'], 'headingDeg' => 15, 'sails' => 'full', 'rowing' => true];
        $this->postJson('/api/v1/movement/intent', $order + ['seq' => 1]);
        self::assertResponseIsSuccessful();
        $track = Plan::fromArray(self::arr($this->json()['plan']));
        $mark = $track->evaluate(self::T0 + 19000);
        $beyond = $track->evaluate(self::T0 + 29000);
        self::assertGreaterThan(40, hypot($beyond->x - $mark->x, $beyond->z - $mark->z));
        $point = ['x' => $mark->x, 'z' => $mark->z];
        $this->postJson('/api/v1/movement/intent', $order + ['seq' => 2, 'stopAt' => $point]);
        self::assertResponseIsSuccessful();
        $plan = Plan::fromArray(self::arr($this->json()['plan']));
        self::assertSame(Plan::ARRIVED, $plan->end);
        self::assertEqualsWithDelta(self::T0 + 19000, $plan->endMs, 1);
        $this->clock->sleep(29);
        $this->postJson('/api/v1/movement/sync', ['epoch' => $ship['epoch']]);
        self::assertResponseIsSuccessful();
        $stopped = Plan::fromArray(self::arr($this->json()['plan']));
        self::assertSame($plan->endMs, $stopped->endMs);
        self::assertSame(0.0, $stopped->evaluate(self::T0 + 29000)->v);

        $this->clock->sleep(120);
        $rejoin = $this->joinAs($guest);
        $held = Plan::fromArray(self::arr($rejoin['plan']));
        self::assertSame(Plan::ARRIVED, $held->end);
        self::assertEquals($point, $held->intent->stopAt);
        self::assertEqualsWithDelta($mark->x, $held->start->x, 0.01);
        self::assertEqualsWithDelta($mark->z, $held->start->z, 0.01);
        $this->postJson('/api/v1/movement/intent', ['epoch' => $rejoin['epoch'], 'seq' => 1] + $order);
        self::assertResponseIsSuccessful();
        self::assertNotSame(Plan::ARRIVED, self::arr($this->json()['plan'])['end']);
    }

    public function testPilotDestinationMustBeBoundedAndCannotMoveTheShipOffItsTrack(): void
    {
        $ship = $this->joinAs($this->startGuest());
        $order = ['epoch' => $ship['epoch'], 'headingDeg' => 90, 'sails' => 'full', 'rowing' => true, 'seq' => 1];
        foreach ([['x' => 123], ['x' => '12', 'z' => 34], ['x' => 0, 'z' => 5000001]] as $invalid) {
            $this->postJson('/api/v1/movement/intent', $order + ['stopAt' => $invalid]);
            self::assertResponseStatusCodeSame(422);
        }
        $this->postJson('/api/v1/movement/intent', $order + ['stopAt' => ['x' => -4000000, 'z' => 0]]);
        self::assertResponseIsSuccessful();
        $plan = self::arr($this->json()['plan']);
        self::assertSame($ship['plan']['start'], $plan['start']);
        self::assertNotSame(Plan::ARRIVED, $plan['end']);
    }

    public function testGuestCanAnchorOnTheBankButCannotMintPersistentFish(): void
    {
        $guest = $this->startGuest();
        $ship = $this->joinAs($guest);
        $epoch = ['epoch' => $ship['epoch']];
        $reef = MovementFixtures::reef('gn-3164603', self::T0);
        $this->db()->executeStatement("UPDATE movement_actor SET plan=JSON_SET(plan,'$.start.x',CAST(? AS SIGNED),'$.start.z',CAST(? AS SIGNED)) WHERE id=?", [$reef['x'], $reef['z'], $ship['plan']['actorId']]);
        $this->postJson('/api/v1/movement/anchor/down', $epoch);
        self::assertResponseIsSuccessful();
        $this->postJson('/api/v1/movement/anchor/down', $epoch);
        self::assertTrue($this->json()['anchored']);
        $this->postJson('/api/v1/movement/sync', $epoch);
        self::assertTrue($this->json()['sea']['anchored']);
        $this->postJson('/api/v1/markets/gn-3164603', [...$epoch, 'commodity' => 'fresh-fish', 'units' => 1, 'side' => 'haul', 'commandId' => 'order-fishing-guest-001']);
        self::assertResponseStatusCodeSame(401);
        $this->postJson('/api/v1/bank/deposit', [...$epoch, 'commandId' => 'guest-deposit-001', 'amountMinor' => 100]);
        self::assertResponseStatusCodeSame(401);
        $this->postJson('/api/v1/movement/anchor/up', $epoch);
        self::assertFalse($this->json()['anchored']);
        self::assertSame(0, $this->rows('captain'));
    }

    public function testGuestContactCannotBlockACaptainOrTheQuay(): void
    {
        $captain = $this->user('Lia');
        $one = $this->startGuest();
        $a = $this->joinAs($one);
        $order = ['epoch' => $a['epoch'], 'headingDeg' => 15, 'sails' => 'full', 'rowing' => true];
        $this->postJson('/api/v1/movement/intent', $order + ['seq' => 1]);
        $track = Plan::fromArray(self::arr($this->json()['plan']));
        $crossing = $track->evaluate(self::T0 + 16000);

        $two = $this->startGuest();
        $b = $this->joinAs($two);
        $this->db()->executeStatement("UPDATE movement_actor SET plan=JSON_SET(plan,'$.start.x',CAST(? AS SIGNED),'$.start.z',CAST(? AS SIGNED)) WHERE id=?", [round($crossing->x), round($crossing->z), $b['plan']['actorId']]);
        $this->as($one);
        $this->postJson('/api/v1/movement/intent', $order + ['seq' => 2]);
        self::assertSame('contact', $this->json()['plan']['end']);

        $this->signIn($captain);
        $this->postJson('/api/v1/movement/join', self::JOIN);
        $this->postJson('/api/v1/movement/intent', $order + ['seq' => 1]);
        self::assertSame($track->end, $this->json()['plan']['end']);
        $this->as($two);
        $this->postJson('/api/v1/movement/dock/gn-3164603', ['epoch' => $b['epoch']]);
        self::assertResponseIsSuccessful();
        $this->as($one);
        $this->postJson('/api/v1/movement/intent', $order + ['seq' => 3]);
        self::assertSame($track->end, $this->json()['plan']['end']);
    }

    public function testOnlyAStillVisitIgnoresMerchantTraffic(): void
    {
        $ship = $this->joinAs($this->startGuest());
        $sync = '/api/v1/movement/sync';
        $aboard = ['epoch' => $ship['epoch']];
        $ashore = $aboard + ['town' => ['port' => 'gn-3164603', 'path' => [], 'heading' => 0, 'look' => ['skin' => 'Honey', 'hair' => 'Chestnut', 'coat' => 'Juniper', 'sash' => 'Gold', 'hat' => true, 'beard' => false, 'queue' => true]]];
        $this->postJson($sync, $aboard);
        self::assertNotEmpty($this->json()['sea']['merchants']);
        self::assertSame(3000, $this->json()['nextPollMs']);
        $this->postJson('/api/v1/movement/dock/gn-3164603', $aboard);
        $this->postJson($sync, $ashore);
        $ashore['town']['path'] = [['x' => 0, 'z' => -3.6]];
        for ($i = 0; $i < 4; ++$i) {
            $this->clock->sleep(6);
            $this->postJson($sync, $ashore);
            self::assertSame(6000, $this->json()['nextPollMs']);
            self::assertNotEmpty($this->json()['sea']['merchants']);
        }
        self::assertGreaterThan($ship['leaseUntilMs'], $this->json()['leaseUntilMs']);
        $ashore['town']['path'] = [['x' => 0, 'z' => 1]];
        $this->postJson($sync, $ashore);
        self::assertSame(3000, $this->json()['nextPollMs']);
        // A second step with no time budget has not moved the walker yet.
        $ashore['town']['path'] = [['x' => 0, 'z' => 2]];
        $this->postJson($sync, $ashore);
        self::assertSame(3000, $this->json()['nextPollMs']);
        $this->postJson($sync, $aboard);
        self::assertSame(3000, $this->json()['nextPollMs']);
        $this->postJson($sync, $aboard);
        self::assertSame(6000, $this->json()['nextPollMs']);
        $this->postJson('/api/v1/movement/intent', $aboard + ['seq' => 1, 'headingDeg' => 90, 'sails' => 'furled', 'rowing' => false]);
        self::assertResponseIsSuccessful();
        $this->postJson($sync, $aboard);
        self::assertSame(3000, $this->json()['nextPollMs'], 'Turning in place keeps the ordinary interval.');
    }

    public function testOnlyDockedPlayersShareValidatedWalksUntilBoarding(): void
    {
        $one = $this->startGuest();
        $a = $this->joinAs($one);
        $two = $this->startGuest();
        $b = $this->joinAs($two);
        $dock = '/api/v1/movement/dock/gn-3164603';
        $sync = '/api/v1/movement/sync';
        $order = ['epoch' => 1, 'town' => ['port' => 'gn-3164603', 'path' => [], 'heading' => 0, 'look' => ['skin' => 'Honey', 'hair' => 'Chestnut', 'coat' => 'Juniper', 'sash' => 'Gold', 'hat' => true, 'beard' => false, 'queue' => true]]];
        $this->postJson($sync, $order);
        self::assertArrayNotHasKey('town', $this->json());
        $this->postJson($dock, ['epoch' => $b['epoch']]);
        $this->postJson($sync, $order);
        self::assertResponseIsSuccessful();
        self::assertSame(-3.6, $this->json()['town']['z']);
        $this->as($one);
        $this->postJson($sync, ['epoch' => 1]);
        self::assertArrayNotHasKey('town', $this->json()['roster'][0]);
        $this->postJson($dock, ['epoch' => $a['epoch']]);
        $this->postJson($sync, $order);
        self::assertSame(3000, $this->json()['nextPollMs']);
        $other = $this->json()['roster'][0];
        self::assertSame($b['plan']['actorId'], $other['actorId']);
        self::assertSame('Juniper', $other['town']['look']['coat']);
        $this->clock->sleep(1);
        $order['town']['path'] = [['x' => 0, 'z' => 20]];
        $this->postJson($sync, $order);
        self::assertEqualsWithDelta(1.2, $this->json()['town']['z'], 0.0001);
        // A late duplicate dock request must not put a walker back at the berth.
        $this->postJson($dock, ['epoch' => $a['epoch']]);
        self::assertResponseIsSuccessful();
        $this->clock->sleep(4);
        $order['town']['path'] = [['x' => 8, 'z' => 12]];
        $this->postJson($sync, $order);
        self::assertEqualsWithDelta(1.2, $this->json()['town']['z'], 0.0001);
        // A straight jump across the Venetian canal fails even with a clear destination.
        $this->clock->sleep(4);
        $order['town']['path'] = [['x' => 12, 'z' => 1.2]];
        $this->postJson($sync, $order);
        self::assertEquals(0, $this->json()['town']['x']);
        // The same guest may reach the opposite bank over the near bridge.
        $this->clock->sleep(4);
        $order['town']['path'] = [['x' => 0, 'z' => 3], ['x' => 12, 'z' => 3]];
        $this->postJson($sync, $order);
        self::assertResponseIsSuccessful();
        self::assertEquals(12, $this->json()['town']['x']);
        self::assertEquals(3, $this->json()['town']['z']);
        $this->postJson($sync, ['epoch' => 1]);
        $this->as($two);
        $this->postJson($sync, $order);
        self::assertArrayNotHasKey('town', $this->json()['roster'][0]);
        $order['town']['port'] = 'gn-3181402';
        $this->postJson($sync, $order);
        self::assertArrayNotHasKey('town', $this->json());
    }

    public function testDockAndHailUseTheCurrentGuestShip(): void
    {
        $one = $this->startGuest();
        $a = $this->joinAs($one);
        $two = $this->startGuest();
        $b = $this->joinAs($two);
        $this->as($one);
        $this->postJson('/api/v1/movement/dock/gn-3181402', ['epoch' => $a['epoch']]);
        self::assertSame('not_at_quay', $this->errorCode());
        $this->postJson('/api/v1/movement/dock/gn-3164603', ['epoch' => $a['epoch'] + 1]);
        self::assertSame('not_joined', $this->errorCode());
        $this->postJson('/api/v1/movement/dock/gn-3164603', ['epoch' => $a['epoch']]);
        self::assertResponseIsSuccessful();
        $this->postJson('/api/v1/movement/hail/'.$a['plan']['actorId'], ['epoch' => $a['epoch']]);
        self::assertSame('out_of_range', $this->errorCode());
        $this->postJson('/api/v1/movement/hail/'.$b['plan']['actorId'], ['epoch' => $a['epoch']]);
        self::assertResponseIsSuccessful();
        $this->as($two);
        $this->postJson('/api/v1/movement/sync', ['epoch' => $b['epoch']]);
        self::assertTrue($this->json()['roster'][0]['hailing']);
        $this->db()->update('movement_actor', ['lease_until_ms' => self::T0], ['id' => $b['plan']['actorId']]);
        $this->as($one);
        $this->postJson('/api/v1/movement/sync', ['epoch' => $a['epoch']]);
        self::assertSame([], $this->json()['roster']);
        self::assertSame(3000, $this->json()['nextPollMs'], 'A pending hail keeps the ordinary interval after the target leaves.');
        $this->db()->update('movement_actor', ['lease_until_ms' => $b['leaseUntilMs']], ['id' => $b['plan']['actorId']]);
        $this->as($two);
        $this->clock->sleep(13);
        $this->postJson('/api/v1/movement/sync', ['epoch' => $b['epoch']]);
        self::assertArrayNotHasKey('hailing', $this->json()['roster'][0]);
    }

    public function testAGuestSessionStartsWithAServerChosenIdentityAndNoAccount(): void
    {
        $accounts = $this->rows('user_account');
        $this->postJson('/api/v1/auth/guest', []);
        self::assertResponseStatusCodeSame(201);
        $label = $this->label();
        self::assertMatchesRegularExpression('/^Guest \d{4}$/', $label);
        self::assertSame(['guest' => ['label' => $label]], $this->json(), 'The guest key never leaves the server.');
        self::assertSame($accounts, $this->rows('user_account'), 'No account row.');

        $this->client->request('GET', '/api/v1/auth/session');
        self::assertSame(['authenticated' => false, 'guestPlay' => true, 'guest' => ['label' => $label]], $this->json());

        $this->postJson('/api/v1/auth/guest', []);
        self::assertResponseStatusCodeSame(200, 'The same session keeps its guest.');
        self::assertSame($label, $this->label());
    }

    public function testTheIdentityNeverComesFromTheBody(): void
    {
        $this->postJson('/api/v1/auth/guest', ['label' => 'Admiral Nelson', 'key' => str_repeat('a', 32)]);
        self::assertResponseStatusCodeSame(422);
        self::assertSame('invalid_input', $this->errorCode());
        $this->client->request('GET', '/api/v1/auth/session');
        self::assertArrayNotHasKey('guest', $this->json());
    }

    public function testTheGuestEndpointKeepsTheApiGuard(): void
    {
        $this->client->request('POST', '/api/v1/auth/guest', server: ['CONTENT_TYPE' => 'text/plain'], content: '{}');
        self::assertResponseStatusCodeSame(415);
        $this->postJson('/api/v1/auth/guest', [], ['HTTP_ORIGIN' => 'https://evil.example']);
        self::assertResponseStatusCodeSame(403);
        self::assertSame('cross_origin', $this->errorCode());
        $this->client->request('POST', '/api/v1/auth/guest', server: ['CONTENT_TYPE' => 'application/json'], content: '{"pad":"'.str_repeat('x', 8200).'"}');
        self::assertResponseStatusCodeSame(413);
    }

    public function testNoGuestWhileGuestPlayIsClosed(): void
    {
        $this->closeGuestPlay();
        $this->postJson('/api/v1/auth/guest', []);
        self::assertResponseStatusCodeSame(403);
        self::assertSame('guest_play_closed', $this->errorCode());
        $this->client->request('GET', '/api/v1/auth/session');
        self::assertSame(['authenticated' => false, 'guestPlay' => false], $this->json());
    }

    public function testASignedInCaptainCannotStartAGuestSession(): void
    {
        $this->signIn($this->user('Anne Bonny'));
        $this->postJson('/api/v1/auth/guest', []);
        self::assertResponseStatusCodeSame(409);
        self::assertSame('signed_in', $this->errorCode());
    }

    public function testGuestSessionsAreRateLimitedPerAddressBeforeAnythingElse(): void
    {
        // The test cache is an array reset between requests: spend the budget in this kernel first.
        /** @var RateLimits $limits */
        $limits = static::getContainer()->get(RateLimits::class);
        for ($i = 0; $i < 10; ++$i) {
            $limits->guestSession('203.0.113.9');
        }
        $this->closeGuestPlay();
        $this->postJson('/api/v1/auth/guest', [], ['REMOTE_ADDR' => '203.0.113.9']);
        self::assertResponseStatusCodeSame(429, 'The limit is checked before the switch.');
        self::assertTrue($this->client->getResponse()->headers->has('Retry-After'));
    }

    public function testAReturningGuestSessionSpendsNoGuestBudget(): void
    {
        // A session that already holds a guest, written the way loginUser() writes one: no request
        // yet, so the limiter's array cache still holds what this test spends below.
        $guest = GuestIdentity::create(self::T0);
        /** @var SessionFactoryInterface $sessions */
        $sessions = static::getContainer()->get('session.factory');
        $session = $sessions->createSession();
        $session->set(GuestSession::ATTRIBUTE, $guest->toSession());
        $session->save();
        $this->client->getCookieJar()->set(new Cookie($session->getName(), $session->getId()));
        /** @var RateLimits $limits */
        $limits = static::getContainer()->get(RateLimits::class);
        for ($i = 0; $i < 10; ++$i) {
            $limits->guestSession('203.0.113.7');
        }
        $this->postJson('/api/v1/auth/guest', [], ['REMOTE_ADDR' => '203.0.113.7']);
        self::assertResponseStatusCodeSame(200, 'A reload gets its guest back without spending the per-address budget.');
        self::assertSame($guest->label, $this->label());
    }

    public function testTheGuestCapRefusesNewGuestsWithRetryAfter(): void
    {
        $max = (int) static::getContainer()->getParameter('app.guest.max_concurrent');
        self::assertSame(50, $max, 'The documented tuning default.');
        for ($i = 0; $i < $max; ++$i) {
            $this->seedGuest('g'.$i, self::T0 + 30000);
        }
        $this->postJson('/api/v1/auth/guest', []);
        self::assertResponseStatusCodeSame(503);
        self::assertSame('guest_capacity', $this->errorCode());
        self::assertSame('30', $this->client->getResponse()->headers->get('Retry-After'));

        // A guest whose lease ended frees its place at once, and may still come back for a while.
        $this->db()->executeStatement("UPDATE movement_actor SET lease_until_ms = ? WHERE guest_key = 'g0'", [self::T0 - 1]);
        $this->postJson('/api/v1/auth/guest', []);
        self::assertResponseStatusCodeSame(201);
        self::assertSame(1, (int) $this->db()->fetchOne("SELECT COUNT(*) FROM movement_actor WHERE guest_key = 'g0'"));
    }

    public function testAGuestJoinsSyncsAndLeavesAndEveryoneSeesTheGuestTag(): void
    {
        $captain = $this->user('Grace O Malley');
        $guest = $this->startGuest();
        $label = $this->label();

        $join = $this->joinAs($guest);
        self::assertResponseIsSuccessful();
        $guestActor = self::int(self::arr($join['plan'])['actorId']);
        self::assertSame(1, $join['epoch']);
        self::assertArrayNotHasKey('condition', $join);
        self::assertEquals(self::getContainer()->get(MovementData::class)->spawn()->rounded()->toArray(), self::arr($join['plan'])['start']);
        $row = $this->db()->fetchAssociative('SELECT user_id, guest_label, load_permille FROM movement_actor WHERE id = ?', [$guestActor]);
        self::assertSame(['user_id' => null, 'guest_label' => $label, 'load_permille' => 0], $row);

        $this->clock->sleep(1);
        $this->as($guest);
        $this->postJson('/api/v1/movement/intent', ['epoch' => 1, 'seq' => 1, 'headingDeg' => 90, 'sails' => 'full', 'rowing' => false]);
        self::assertSame('accepted', $this->json()['outcome']);

        // The captain sees the guest, tagged as a guest with its label.
        $this->signIn($captain);
        $this->postJson('/api/v1/movement/join', self::JOIN);
        $captainActor = self::int(self::arr($this->json()['plan'])['actorId']);
        $this->clock->sleep(2);
        $this->postJson('/api/v1/movement/sync', ['epoch' => 1]);
        $entry = self::arr(self::arr($this->json()['roster'])[0] ?? null);
        self::assertSame(['actorId' => $guestActor, 'kind' => 'guest', 'name' => $label, 'hullId' => 'hero-merchant'], array_diff_key($entry, ['plan' => 1]));
        self::assertArrayNotHasKey('intent', self::arr($entry['plan']));

        // The guest sees the captain by the account's display name.
        $this->as($guest);
        $this->postJson('/api/v1/movement/sync', ['epoch' => 1]);
        self::assertResponseIsSuccessful();
        self::assertArrayNotHasKey('condition', self::arr($this->json()['sea']));
        $entry = self::arr(self::arr($this->json()['roster'])[0] ?? null);
        self::assertSame(['actorId' => $captainActor, 'kind' => 'captain', 'name' => 'Grace O Malley', 'hullId' => 'hero-merchant'], array_diff_key($entry, ['plan' => 1]));
        $raw = (string) $this->client->getResponse()->getContent();
        self::assertStringNotContainsString('@example.test', $raw);
        self::assertStringNotContainsString((string) $this->guestKey($guestActor), $raw);

        // Leaving ends the guest ship: nothing is kept.
        $this->postJson('/api/v1/movement/leave', ['epoch' => 1]);
        self::assertResponseIsSuccessful();
        self::assertSame(0, (int) $this->db()->fetchOne('SELECT COUNT(*) FROM movement_actor WHERE id = ?', [$guestActor]));
        $this->postJson('/api/v1/movement/sync', ['epoch' => 1]);
        self::assertResponseStatusCodeSame(409);
        self::assertSame('not_joined', $this->errorCode());
    }

    public function testGuestsLeaveWithinOneSyncOnceGuestPlayCloses(): void
    {
        $captain = $this->user('Anne Bonny');
        $guest = $this->startGuest();
        $this->joinAs($guest);
        $guestActor = self::int(self::arr($this->json()['plan'])['actorId']);
        $this->signIn($captain);
        $this->postJson('/api/v1/movement/join', self::JOIN);
        $this->postJson('/api/v1/movement/sync', ['epoch' => 1]);
        self::assertCount(1, self::arr($this->json()['roster']));

        $this->closeGuestPlay();
        $this->signIn($captain);
        $this->postJson('/api/v1/movement/sync', ['epoch' => 1]);
        self::assertResponseIsSuccessful();
        self::assertSame([], $this->json()['roster'], 'The captain stops seeing guests at the next sync.');

        $this->as($guest);
        $this->postJson('/api/v1/movement/sync', ['epoch' => 1]);
        self::assertResponseStatusCodeSame(403);
        self::assertSame('guest_play_closed', $this->errorCode());
        self::assertSame(0, (int) $this->db()->fetchOne('SELECT COUNT(*) FROM movement_actor WHERE id = ?', [$guestActor]), 'The guest ship is deleted.');
        $this->postJson('/api/v1/movement/join', self::JOIN);
        self::assertResponseStatusCodeSame(403);
        self::assertSame('guest_play_closed', $this->errorCode());
    }

    public function testTheCronPurgesExpiredGuestsAndEveryGuestWhileClosed(): void
    {
        $this->seedGuest('live', self::T0 + 30000);
        $this->seedGuest('dropped', self::T0 - GuestSession::RETURN_MS + 1);
        $this->seedGuest('dead', self::T0 - GuestSession::RETURN_MS);
        $captain = $this->user('Mary Read');
        $this->signIn($captain);
        $this->postJson('/api/v1/movement/join', self::JOIN);

        $this->console('app:cron:run');
        self::assertEqualsCanonicalizing(['live', 'dropped'], $this->db()->fetchFirstColumn('SELECT guest_key FROM movement_actor WHERE guest_key IS NOT NULL'));

        $this->closeGuestPlay();
        $this->console('app:cron:run');
        self::assertSame(0, (int) $this->db()->fetchOne('SELECT COUNT(*) FROM movement_actor WHERE guest_key IS NOT NULL'));
        self::assertSame(1, (int) $this->db()->fetchOne('SELECT COUNT(*) FROM movement_actor WHERE user_id = ?', [$captain->getId()]), 'Captains are kept.');
    }

    public function testAGuestWhoLosesTheConnectionComesBackWhereTheShipStopped(): void
    {
        $guest = $this->startGuest();
        $ship = $this->joinAs($guest);
        $this->postJson('/api/v1/movement/intent', ['epoch' => $ship['epoch'], 'seq' => 1, 'headingDeg' => 15, 'sails' => 'full', 'rowing' => true]);
        self::assertResponseIsSuccessful();
        $plan = Plan::fromArray(self::arr($this->json()['plan']));
        $this->clock->sleep(90);

        // Meanwhile another guest arrives and the cron runs.
        $this->startGuest();
        $this->console('app:cron:run');

        $this->as($guest);
        $this->postJson('/api/v1/movement/join', self::JOIN + ['resumeEpoch' => $ship['epoch']]);
        self::assertResponseIsSuccessful();
        self::assertSame($ship['epoch'] + 1, $this->json()['epoch']);
        $back = Plan::fromArray(self::arr($this->json()['plan']))->start;
        $stopped = $plan->evaluate($plan->endMs);
        self::assertGreaterThan(20, hypot($stopped->x - $plan->start->x, $stopped->z - $plan->start->z));
        self::assertEqualsWithDelta($stopped->x, $back->x, 0.01);
        self::assertEqualsWithDelta($stopped->z, $back->z, 0.01);
    }

    public function testAnIdleGuestExpiresLikeACaptainAndIsPurged(): void
    {
        $guest = $this->startGuest();
        $this->joinAs($guest);
        $this->clock->sleep(51);
        $this->as($guest);
        $this->postJson('/api/v1/movement/sync', ['epoch' => 1]);
        self::assertResponseStatusCodeSame(409);
        self::assertSame('lease_expired', $this->errorCode());

        // Once nobody can come back to it, the next guest session start purges the ship.
        $this->clock->sleep(GuestSession::RETURN_MS / 1000);
        $this->client->getCookieJar()->clear();
        $this->postJson('/api/v1/auth/guest', []);
        self::assertSame(0, (int) $this->db()->fetchOne('SELECT COUNT(*) FROM movement_actor'));
    }

    public function testSigningInOrOutEndsTheGuestIdentityAndItsShip(): void
    {
        $this->user('Jack Rackham');
        $this->startGuest();
        $this->postJson('/api/v1/movement/join', self::JOIN);
        self::assertResponseIsSuccessful();

        $this->postJson('/api/v1/auth/login', ['email' => 'jack.rackham@example.test', 'password' => \App\Tests\Factory::PASSWORD]);
        self::assertResponseIsSuccessful();
        self::assertSame(0, (int) $this->db()->fetchOne('SELECT COUNT(*) FROM movement_actor WHERE guest_key IS NOT NULL'), 'The guest ship left with the guest.');
        $this->client->request('GET', '/api/v1/auth/session');
        self::assertTrue($this->json()['authenticated']);
        self::assertArrayNotHasKey('guest', $this->json());

        $this->client->getCookieJar()->clear();
        $this->startGuest();
        $this->postJson('/api/v1/movement/join', self::JOIN);
        $this->postJson('/api/v1/auth/logout', []);
        self::assertResponseStatusCodeSame(204);
        self::assertSame(0, (int) $this->db()->fetchOne('SELECT COUNT(*) FROM movement_actor'));
        $this->client->request('GET', '/api/v1/auth/session');
        self::assertSame(['authenticated' => false, 'guestPlay' => true], $this->json());
        $this->postJson('/api/v1/movement/sync', ['epoch' => 1]);
        self::assertResponseStatusCodeSame(401);
    }

    public function testAnOldGuestTabCannotSteerTheCaptainWhoSignedIn(): void
    {
        $guestTab = ['HTTP_X_MAESTRALE_CAPTAIN' => 'guest'];
        $this->startGuest();
        $this->postJson('/api/v1/movement/join', self::JOIN, $guestTab);
        self::assertResponseIsSuccessful();
        $steer = ['epoch' => 1, 'seq' => 9, 'headingDeg' => 90, 'sails' => 'full', 'rowing' => false];
        $this->postJson('/api/v1/movement/intent', $steer, $guestTab);
        self::assertResponseIsSuccessful();

        $this->client->loginUser($this->user('Jack Rackham'));
        $this->postJson('/api/v1/movement/join', self::JOIN);
        self::assertResponseIsSuccessful();
        $plan = $this->db()->fetchOne('SELECT plan FROM movement_actor WHERE captain_id IS NOT NULL');
        $this->postJson('/api/v1/movement/intent', ['seq' => 10] + $steer, $guestTab);
        self::assertResponseStatusCodeSame(403);
        self::assertSame('guest_signed_in', $this->errorCode());
        self::assertSame($plan, $this->db()->fetchOne('SELECT plan FROM movement_actor WHERE captain_id IS NOT NULL'));
        $this->client->request('GET', '/api/v1/market-book', server: $guestTab);
        self::assertSame('guest_signed_in', $this->errorCode(), 'Nor read the captain\'s market book.');
    }

    public function testOnlyTheMovementRoutesAdmitAGuest(): void
    {
        $this->startGuest();
        foreach (['GET /api/v1/captain', 'GET /api/v1/me', 'POST /api/v1/captain', 'PUT /api/v1/captain/look', 'POST /api/v1/presence/sync', 'PUT /api/v1/captain/guide'] as $route) {
            [$method, $path] = explode(' ', $route);
            $this->client->request($method, $path, server: ['CONTENT_TYPE' => 'application/json'], content: '{}');
            self::assertResponseStatusCodeSame(401, $route);
        }
        $this->client->request('GET', '/api/v1/movement/sync');
        self::assertResponseStatusCodeSame(405);
    }

    public function testAGuestOnTheSeaCannotUseAQuaysideMarket(): void
    {
        $guest = $this->startGuest();
        $this->postJson('/api/v1/movement/join', self::JOIN);
        self::assertResponseStatusCodeSame(200);
        $tables = ['captain', 'captain_cargo', 'port_stock', 'action_receipt', 'ledger_entry'];
        $before = array_map(fn (string $t): mixed => $this->db()->fetchOne("SELECT COUNT(*) FROM {$t}"), $tables);

        $this->as($guest);
        $this->client->request('GET', '/api/v1/markets/gn-3164603');
        self::assertResponseStatusCodeSame(401);
        $order = ['commodity' => 'grain', 'units' => 5, 'side' => 'buy', 'maxTotal' => 932, 'epoch' => 1, 'commandId' => 'guest-order-0001'];
        $this->postJson('/api/v1/markets/gn-3164603', $order);
        self::assertResponseStatusCodeSame(401);

        self::assertSame($before, array_map(fn (string $t): mixed => $this->db()->fetchOne("SELECT COUNT(*) FROM {$t}"), $tables), 'A guest leaves no market, captain or ledger rows.');
    }

    public function testGuestsHaveLowerRateLimitsThanCaptains(): void
    {
        self::bootKernel();
        /** @var RateLimits $limits */
        $limits = static::getContainer()->get(RateLimits::class);
        $guest = Actor::guest(str_repeat('b', 32), 'Guest 1000');
        $captain = Actor::captain(42, 7);
        self::assertSame(6, self::spend(static fn () => $limits->movementIntent($guest)), 'Guest intent burst.');
        self::assertSame(8, self::spend(static fn () => $limits->movementIntent($captain)), 'Captain intent burst.');
        self::assertSame(8, self::spend(static fn () => $limits->movementSync($guest)), 'Guest sync burst.');
        self::assertSame(10, self::spend(static fn () => $limits->movementSync($captain)), 'Captain sync burst.');
        self::assertSame(0, self::spend(static fn () => $limits->movementIntent(Actor::guest(str_repeat('b', 32), 'Guest 2000'))), 'Keyed by the guest key.');
        self::assertSame(6, self::spend(static fn () => $limits->movementIntent(Actor::guest(str_repeat('c', 32), 'Guest 1000'))), 'Another guest has its own bucket.');
    }

    /** How many calls pass before the first 429. */
    private static function spend(callable $consume): int
    {
        for ($passed = 0; $passed < 100; ++$passed) {
            try {
                $consume();
            } catch (TooManyRequestsHttpException) {
                return $passed;
            }
        }

        return $passed;
    }

    public function testAdminSeesGuestsTaggedAndCanRemoveOne(): void
    {
        $captain = $this->user('Anne Bonny');
        $guest = $this->startGuest();
        $label = $this->label();
        $this->joinAs($guest);
        $guestActor = self::int(self::arr($this->json()['plan'])['actorId']);
        $this->signIn($captain);
        $this->postJson('/api/v1/movement/join', self::JOIN);

        $admin = $this->user('Harbour Master', admin: true);
        $this->signIn($admin);
        $this->client->request('GET', '/admin/world/ships.json');
        $ships = self::arr($this->json()['ships']);
        self::assertCount(2, $ships);
        $byKind = [];
        foreach ($ships as $ship) {
            $ship = self::arr($ship);
            $byKind[(string) $ship['kind']] = $ship;
        }
        self::assertSame(['actorId', 'kind', 'userId', 'name', 'hullId', 'sceneId', 'plan', 'leaseUntilMs'], array_keys($byKind['guest']));
        self::assertSame(['actorId' => $guestActor, 'kind' => 'guest', 'userId' => null, 'name' => $label], \array_slice($byKind['guest'], 0, 4));
        self::assertSame(['kind' => 'captain', 'userId' => $captain->getId(), 'name' => 'Anne Bonny'], \array_slice($byKind['captain'], 1, 3));

        // Removing a captain this way is refused; a bad token is refused.
        $crawler = $this->client->request('GET', '/admin/world');
        $token = (string) $crawler->filter('#world-root')->attr('data-remove-token');
        $this->client->request('POST', '/admin/world/ships/'.self::int($byKind['captain']['actorId']).'/remove', ['_token' => $token]);
        self::assertResponseRedirects('/admin/world');
        self::assertSame(2, (int) $this->db()->fetchOne('SELECT COUNT(*) FROM movement_actor WHERE removed_at_ms IS NULL'));
        $this->client->request('POST', '/admin/world/ships/'.$guestActor.'/remove', ['_token' => 'nope']);
        self::assertResponseStatusCodeSame(403);

        $this->client->request('POST', '/admin/world/ships/'.$guestActor.'/remove', ['_token' => $token]);
        self::assertResponseRedirects('/admin/world');
        $this->client->followRedirect();
        self::assertSelectorTextContains('.notice.success', $label.' was removed from the shared sea.');
        $audit = $this->db()->fetchAssociative('SELECT actor_id, context FROM audit_event WHERE type = ? ORDER BY id DESC LIMIT 1', [AuditType::ADMIN_REMOVE_GUEST_SHIP]);
        self::assertIsArray($audit);
        self::assertSame($admin->getId(), (int) $audit['actor_id']);
        self::assertStringContainsString($label, (string) $audit['context']);

        $this->client->request('GET', '/admin/world/ships.json');
        self::assertCount(1, self::arr($this->json()['ships']), 'The guest ship left the world view.');
        $this->as($guest);
        $this->postJson('/api/v1/movement/sync', ['epoch' => 1]);
        self::assertResponseStatusCodeSame(403);
        self::assertSame('guest_removed', $this->errorCode());
        $this->postJson('/api/v1/movement/join', self::JOIN + ['resumeEpoch' => 1, 'joinId' => 'tab-guest-1']);
        self::assertSame('guest_removed', $this->errorCode(), 'An automatic re-join cannot bring it back.');
        self::assertSame(WorldController::REMOVE_TOKEN, 'admin-world-remove-guest');
    }

    public function testTheCapCountsAGuestWhoComesBackAfterTheLease(): void
    {
        $guest = $this->startGuest();
        $max = (int) static::getContainer()->getParameter('app.guest.max_concurrent');
        for ($i = 0; $i < $max; ++$i) {
            $this->seedGuest('c'.$i, self::T0 + 30000);
        }
        $this->as($guest);
        $this->postJson('/api/v1/movement/join', self::JOIN);
        self::assertResponseStatusCodeSame(503);
        self::assertSame('guest_capacity', $this->errorCode());
        self::assertSame($max, (int) $this->db()->fetchOne('SELECT COUNT(*) FROM movement_actor'), 'The placeholder row was rolled back.');

        $this->db()->executeStatement("DELETE FROM movement_actor WHERE guest_key = 'c0'");
        $ship = $this->joinAs($guest);
        $this->postJson('/api/v1/movement/join', self::JOIN);
        self::assertResponseIsSuccessful();
        self::assertSame($ship['epoch'] + 1, $this->json()['epoch'], 'A guest still at sea keeps the place.');
        $this->clock->sleep(51);
        $this->db()->executeStatement('UPDATE movement_actor SET lease_until_ms = ? WHERE CHAR_LENGTH(guest_key) < 5', [self::T0 + 90000]);
        $this->seedGuest('newcomer', self::T0 + 90000);
        $this->as($guest);
        $rejoin = self::JOIN + ['resumeEpoch' => $ship['epoch'] + 1];
        $this->postJson('/api/v1/movement/join', $rejoin);
        self::assertSame('guest_capacity', $this->errorCode());
        $this->db()->executeStatement("DELETE FROM movement_actor WHERE guest_key = 'newcomer'");
        $this->postJson('/api/v1/movement/join', $rejoin);
        self::assertResponseIsSuccessful();
    }

    /** Starts a guest session in a fresh cookie jar and returns its session cookie. */
    private function startGuest(): Cookie
    {
        $this->client->getCookieJar()->clear();
        $this->postJson('/api/v1/auth/guest', []);
        self::assertResponseStatusCodeSame(201);
        $cookie = $this->client->getCookieJar()->get('MOCKSESSID');
        self::assertInstanceOf(Cookie::class, $cookie);

        return $cookie;
    }

    /** Signs in in a fresh cookie jar: loginUser() writes into whatever session the jar holds. */
    private function signIn(User $user): void
    {
        $this->client->getCookieJar()->clear();
        $this->client->loginUser($user);
    }

    /** Switches the browser to the guest's session. */
    private function as(Cookie $guest): void
    {
        $this->client->getCookieJar()->clear();
        $this->client->getCookieJar()->set($guest);
    }

    /** @return array<string, mixed> */
    private function joinAs(Cookie $guest): array
    {
        $this->as($guest);
        $this->postJson('/api/v1/movement/join', self::JOIN);

        return $this->json();
    }

    private function label(): string
    {
        $guest = self::arr($this->json()['guest'] ?? null);

        return (string) $guest['label'];
    }

    private function guestKey(int $actorId): string|false
    {
        return $this->db()->fetchOne('SELECT guest_key FROM movement_actor WHERE id = ?', [$actorId]);
    }

    private function closeGuestPlay(): void
    {
        /** @var GameSettings $settings */
        $settings = static::getContainer()->get(GameSettings::class);
        $settings->setGuestPlay(false, $this->user('Settings Admin '.random_int(100, 999), admin: true));
    }

    private function seedGuest(string $key, int $leaseUntilMs): void
    {
        $plan = ['v' => 1, 'actorId' => 0, 'sceneId' => 'sea:mediterranean', 'epoch' => 1, 'rev' => 1, 't0' => self::T0, 'start' => ['x' => 0, 'z' => -1470, 'h' => 0, 'v' => 0], 'legs' => [], 'endMs' => self::T0, 'end' => 'open', 'wind' => ['rev' => 1, 'fromDeg' => 244, 'kn' => 13, 'sea' => 'breeze'], 'intent' => ['seq' => 0, 'headingDeg' => 0, 'sails' => 'furled', 'rowing' => false]];
        $this->db()->insert('movement_actor', [
            'guest_key' => $key, 'guest_label' => 'Guest 1234', 'scene_id' => 'sea:mediterranean', 'hull_id' => 'hero-merchant', 'join_id' => '', 'load_permille' => 0,
            'epoch' => 1, 'revision' => 1, 'intent_seq' => 0, 'intent' => json_encode($plan['intent']), 'plan' => json_encode($plan),
            'plan_end_ms' => self::T0, 'lease_until_ms' => $leaseUntilMs, 'lease_renewed_ms' => self::T0, 'updated_at_ms' => self::T0,
        ]);
    }

    private function rows(string $table): int
    {
        return (int) $this->db()->fetchOne('SELECT COUNT(*) FROM '.$table);
    }

    private function console(string $command): void
    {
        $application = new \Symfony\Bundle\FrameworkBundle\Console\Application(static::$kernel ?? self::bootKernel());
        $application->setAutoExit(false);
        $output = new \Symfony\Component\Console\Output\BufferedOutput();
        self::assertSame(0, $application->run(new \Symfony\Component\Console\Input\ArrayInput(['command' => $command]), $output), $output->fetch());
    }

    /** @return array<array-key, mixed> */
    private static function arr(mixed $v): array
    {
        self::assertIsArray($v);

        return $v;
    }

    private static function int(mixed $v): int
    {
        self::assertIsInt($v);

        return $v;
    }
}
