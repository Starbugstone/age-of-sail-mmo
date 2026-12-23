<?php

declare(strict_types=1);

namespace App\Tests\Functional;

use App\Captain\CaptainRoster;
use App\Entity\User;
use App\Movement\Actor;
use App\Movement\CoastGuard;
use App\Movement\Intent;
use App\Movement\Leg;
use App\Movement\MovementData;
use App\Movement\MovementStore;
use App\Movement\Plan;
use App\Movement\Pose;
use App\Movement\Shipping;
use App\Movement\Trajectory;
use App\Tests\Unit\Movement\MovementFixtures;
use Symfony\Component\Clock\ClockInterface;
use Symfony\Component\Clock\Test\ClockSensitiveTrait;

final class MovementTest extends WebCase
{
    use ClockSensitiveTrait;

    /** A cycle start of the lab forecast: wind from 244° at 13 kn until +60 s. */
    private const T0 = 1797163200000;

    private ClockInterface $clock;

    protected function setUp(): void
    {
        parent::setUp();
        $this->clock = static::mockTime('2026-12-13 12:00:00 UTC');
    }

    public function testSharedMerchantsAndFishingAtAnchor(): void
    {
        $a = $this->user('Luca');
        $b = $this->user('Bianca');
        $this->join($a);
        $this->join($b);
        $traffic = self::arr(self::arr($this->sync($a, 1)['sea'])['merchants']);
        self::assertGreaterThanOrEqual(6, count($traffic));
        self::assertSame($traffic, self::arr($this->sync($b, 1)['sea'])['merchants']);
        $down = '/api/v1/movement/anchor/down';
        $this->postJson($down, ['epoch' => 1]);
        self::assertSame('too_deep', $this->errorCode());
        $reef = MovementFixtures::reef('gn-3164603', self::T0);
        $this->seed($b, $reef['x'], $reef['z'], self::T0 + 180000);
        $this->postJson($down, ['epoch' => 1]);
        self::assertResponseIsSuccessful();
        $this->intent($b, 1, 1, 90, 'full', true);
        self::assertSame('stale', $this->json()['outcome']);
        $market = '/api/v1/markets/gn-3164603';
        $cast = ['epoch' => 1, 'commodity' => 'fresh-fish', 'units' => 1, 'side' => 'cast', 'commandId' => 'order-fishing-cast-001'];
        $theirs = $this->db()->fetchOne('SELECT captain_id FROM movement_actor WHERE user_id = ?', [$a->getId()]);
        $mine = $this->db()->fetchOne('SELECT captain_id FROM movement_actor WHERE user_id = ?', [$b->getId()]);
        $pin = ['HTTP_X_MAESTRALE_CAPTAIN' => (string) $mine];
        $this->postJson($market, $cast, ['HTTP_X_MAESTRALE_CAPTAIN' => (string) $theirs]);
        self::assertSame('captain_unknown', $this->errorCode());
        $this->postJson('/api/v1/markets/gn-2974733', $cast);
        self::assertSame('off_bank', $this->errorCode());
        $this->postJson($market, $cast, $pin);
        self::assertResponseIsSuccessful();
        $haul = [...$cast, 'side' => 'haul', 'commandId' => 'order-fishing-haul-001'];
        $this->postJson($market, $haul);
        self::assertSame('not_ready', $this->errorCode());
        $this->clock->sleep(121);
        $this->join($b);
        $sync = $this->sync($b, 2);
        self::assertTrue(self::arr($sync['sea'])['anchored']);
        self::assertSame(self::T0, self::arr($sync['sea'])['castMs']);
        $haul['epoch'] = 2;
        $this->postJson($market, $haul, $pin);
        self::assertResponseIsSuccessful();
        $this->postJson($market, $haul, $pin);
        self::assertSame(4, $this->json()['board']['hold']['fresh-fish']);
        self::assertSame(0, $this->json()['board']['cost']['hold']['fresh-fish']);
        $this->postJson($market, [...$cast, 'epoch' => 2, 'commandId' => 'order-fishing-cast-002']);
        self::assertSame('net_busy', $this->errorCode());
        $this->postJson('/api/v1/movement/anchor/up', ['epoch' => 2]);
        self::assertFalse(self::arr($this->sync($b, 2)['sea'])['anchored']);
        self::assertSame([], static::getContainer()->get(\App\Economy\LedgerAudit::class)->checkAll());
    }

    public function testAHaulBelongsToTheGroundWhereTheNetsWereSet(): void
    {
        /** @var array{grounds:list<array{kind:string, nearestPort:string, spots:list<array{x:int,z:int}>}>} $catalog */
        $catalog = json_decode((string) file_get_contents(\dirname(__DIR__, 3).'/shared/data/world/mediterranean/fishing-grounds.json'), true, 32, \JSON_THROW_ON_ERROR);
        [$first, $second] = array_values(array_filter($catalog['grounds'], static fn (array $g): bool => 'shoal' === $g['kind']));
        $day = intdiv(self::T0, 86400000);
        $from = $first['spots'][$day % \count($first['spots'])];
        $to = $second['spots'][$day % \count($second['spots'])];
        $user = $this->user('Adelia');
        $this->join($user);
        $this->seed($user, $from['x'], $from['z'], self::T0 + 300000);
        $cast = ['epoch' => 1, 'commodity' => 'fresh-fish', 'units' => 1, 'side' => 'cast', 'commandId' => 'cast-first-shoal'];
        $this->postJson('/api/v1/markets/'.$first['nearestPort'], $cast);
        self::assertResponseIsSuccessful();
        $this->clock->sleep(121);
        // Simulate a voyage advancing between two syncs, preserving all the stored gear.
        $this->db()->executeStatement("UPDATE movement_actor SET plan = JSON_SET(plan, '$.start.x', CAST(? AS SIGNED), '$.start.z', CAST(? AS SIGNED)) WHERE id = ?", [$to['x'], $to['z'], $this->actorId($user)]);
        $market = '/api/v1/markets/'.$second['nearestPort'];
        $this->postJson($market, [...$cast, 'side' => 'haul', 'commandId' => 'haul-different-shoal']);
        self::assertSame('off_bank', $this->errorCode());
        self::assertNull(self::arr($this->sync($user, 1)['sea'])['castMs']);
        $this->postJson($market, [...$cast, 'commandId' => 'cast-second-shoal']);
        self::assertResponseIsSuccessful();
        self::assertSame([], $this->json()['board']['hold']);
    }

    public function testOffshoreShoalHoveToShallowBankTrollingLaneAndNightLamp(): void
    {
        $data = static::getContainer()->get(MovementData::class);
        $path = \dirname(__DIR__, 3).'/shared/data/world/mediterranean/fishing-grounds.json';
        /** @var array{grounds: list<array<string, mixed>>} $catalog */
        $catalog = json_decode((string) file_get_contents($path), true, 32, \JSON_THROW_ON_ERROR);
        $byKind = [];
        foreach ($catalog['grounds'] as $g) {
            $byKind[(string) $g['kind']] ??= $g;
        }
        $day = intdiv(self::T0, 86400000);

        // 1. Open-sea shoal: deep water refuses anchor, but hove-to (furled, <1 kn) casts & hauls without anchor!
        $shoal = $byKind['shoal'];
        /** @var list<array{x:int,z:int}> $shoalSpots */
        $shoalSpots = $shoal['spots'];
        $sp = $shoalSpots[$day % \count($shoalSpots)];
        $u1 = $this->user('Elena');
        $this->join($u1);
        $this->seed($u1, $sp['x'], $sp['z'], self::T0 + 300000);
        $this->postJson('/api/v1/movement/anchor/down', ['epoch' => 1]);
        self::assertSame('too_deep', $this->errorCode());
        $market = '/api/v1/markets/'.(string) $shoal['nearestPort'];
        $cast = ['epoch' => 1, 'commodity' => 'fresh-fish', 'units' => 1, 'side' => 'cast', 'commandId' => 'offshore-shoal-cast'];
        $this->postJson($market, $cast);
        self::assertResponseIsSuccessful();
        $this->clock->sleep(121);
        $this->join($u1);
        $this->postJson($market, [...$cast, 'epoch' => 2, 'side' => 'haul', 'commandId' => 'offshore-shoal-haul']);
        self::assertResponseIsSuccessful();
        $shoalGround = $data->offshoreGroundAt(new Pose($sp['x'], $sp['z'], 0, 0), self::T0);
        self::assertNotNull($shoalGround);
        $expectedBout = $data->feedingBout($shoalGround, self::T0);
        self::assertSame($expectedBout ? 9 : 6, $this->json()['board']['hold']['bluefin-tuna']);

        // 2. Offshore shallow bank: real ETOPO1 <= 40 m bank allows anchoring far from shore!
        $bank = $byKind['bank'];
        /** @var list<array{x:int,z:int}> $bankSpots */
        $bankSpots = $bank['spots'];
        $bp = $bankSpots[$day % \count($bankSpots)];
        $u2 = $this->user('Marco');
        $this->join($u2);
        $this->seed($u2, $bp['x'], $bp['z'], self::T0 + 300000);
        $this->postJson('/api/v1/movement/anchor/down', ['epoch' => 1]);
        self::assertResponseIsSuccessful();
        $bankMarket = '/api/v1/markets/'.(string) $bank['nearestPort'];
        $this->postJson($bankMarket, [...$cast, 'commandId' => 'offshore-bank-cast']);
        self::assertResponseIsSuccessful();

        $this->clock->sleep(60);
        $this->postJson($bankMarket, [...$cast, 'side' => 'haul', 'commandId' => 'offshore-bank-haul']);
        self::assertResponseIsSuccessful();
        self::assertSame(3, $this->json()['board']['hold']['sea-bream']);

        // 3. Trolling lane: refuses stopped ship, succeeds while sailing >= 2 kn!
        $lane = $byKind['trolling-lane'];
        /** @var array{x:int,z:int} $from */
        $from = $lane['from'];
        /** @var array{x:int,z:int} $to */
        $to = $lane['to'];
        $mx = ($from['x'] + $to['x']) / 2;
        $mz = ($from['z'] + $to['z']) / 2;
        $u3 = $this->user('Chiara');
        $this->join($u3);
        $this->seed($u3, $mx, $mz, self::T0 + 300000);
        $laneMarket = '/api/v1/markets/'.(string) $lane['nearestPort'];
        $this->postJson($laneMarket, [...$cast, 'commandId' => 'lane-stopped-cast']);
        self::assertSame('too_slow', $this->errorCode());

        // Seed moving at 3 m/s (~5.8 kn) along the lane for 150 s so both cast and haul run under way
        $nowMs = (int) $this->clock->now()->format('Uv');
        $heading = atan2($to['x'] - $from['x'], $to['z'] - $from['z']);
        $movingIntent = new Intent(1, rad2deg($heading), 'full', false, null);
        $leg = new Leg(150000, 0.0, 3.0, 5.0, 1.0);
        $this->store($u3, static fn (int $id): array => [
            'scene_id' => 'sea:mediterranean', 'hull_id' => 'hero-merchant', 'join_id' => '', 'load_permille' => 0, 'epoch' => 1, 'revision' => 2,
            'intent_seq' => 1, 'intent' => $movingIntent,
            'plan' => new Plan($id, 'sea:mediterranean', 1, 2, $nowMs, new Pose($mx, $mz, $heading, 3.0), [$leg], $nowMs + 150000, 'open', ['rev' => 1, 'fromDeg' => 244, 'kn' => 13, 'sea' => 'breeze'], $movingIntent),
            'anchored' => false, 'cast_ms' => null, 'fish_ready_ms' => null, 'plan_end_ms' => $nowMs + 150000, 'lease_until_ms' => $nowMs + 300000, 'lease_renewed_ms' => $nowMs, 'updated_at_ms' => $nowMs,
        ]);
        $this->postJson($laneMarket, [...$cast, 'commandId' => 'lane-moving-cast']);
        self::assertResponseIsSuccessful();
        $this->clock->sleep(90);
        $this->postJson($laneMarket, [...$cast, 'side' => 'haul', 'commandId' => 'lane-moving-haul']);
        self::assertResponseIsSuccessful();
        self::assertGreaterThanOrEqual(3, $this->json()['board']['hold']['swordfish']);

        // 4. Night lamp ground: midday refuses with daylight_only
        $lamp = $byKind['lamp'];
        /** @var list<array{x:int,z:int}> $lampSpots */
        $lampSpots = $lamp['spots'];
        $lp = $lampSpots[$day % \count($lampSpots)];
        $u4 = $this->user('Matteo');
        $this->join($u4);
        $this->seed($u4, $lp['x'], $lp['z'], $nowMs + 300000);
        $this->postJson('/api/v1/markets/'.(string) $lamp['nearestPort'], [...$cast, 'commandId' => 'offshore-lamp-day-001']);
        self::assertSame('daylight_only', $this->errorCode());

        $this->clock->sleep(8 * 3600);
        $night = (int) $this->clock->now()->format('Uv');
        $this->seed($u4, $lp['x'], $lp['z'], $night + 300000);
        $lampMarket = '/api/v1/markets/'.(string) $lamp['nearestPort'];
        $this->postJson($lampMarket, [...$cast, 'commandId' => 'offshore-lamp-night']);
        self::assertResponseIsSuccessful();
        $this->clock->sleep(121);
        $haul = [...$cast, 'side' => 'haul', 'commandId' => 'offshore-lamp-haul'];
        $this->postJson($lampMarket, [...$haul, 'commodity' => 'shrieking-eels']);
        self::assertSame('invalid_order', $this->errorCode());
        $this->postJson($lampMarket, $haul);
        self::assertResponseIsSuccessful();
        $this->postJson($lampMarket, $haul);
        self::assertSame('shrieking-eels', $this->json()['receipt']['commodity']);
        self::assertSame(['shrieking-eels' => 7], $this->json()['board']['hold']);
        self::assertSame(0, $this->json()['board']['cost']['hold']['shrieking-eels']);

        $port = static::getContainer()->get(\App\World\WorldMap::class)->settlement('gn-3164603');
        self::assertNotNull($port);
        $quay = $port['quay'];
        $this->seed($u4, $quay['x'], $quay['z'], $night + 300000);
        $venice = '/api/v1/markets/gn-3164603';
        $order = ['commodity' => 'shrieking-eels', 'units' => 3, 'epoch' => 1];
        $this->postJson($venice, [...$order, 'side' => 'buy', 'maxTotal' => 9999, 'commandId' => 'order-buy-night-eels']);
        self::assertSame('not_traded', $this->errorCode());
        $this->postJson($venice, [...$order, 'side' => 'store', 'commandId' => 'store-night-eels']);
        self::assertSame(3, $this->json()['board']['entrepot']['shrieking-eels']);
        $this->postJson($venice, [...$order, 'side' => 'withdraw', 'commandId' => 'withdraw-night-eels']);
        $board = $this->json()['board'];
        $stock = $board['stock']['fresh-fish'];
        $ordinary = static::getContainer()->get(\App\Market\MarketRules::class)->quote($board['lines']['fresh-fish'], $stock, false, 3);
        $price = $ordinary + 3 * 150;
        $sale = [...$order, 'side' => 'sell', 'minTotal' => $price, 'commandId' => 'order-sell-night-eels'];
        $this->postJson($venice, [...$sale, 'minTotal' => $price + 1]);
        self::assertSame('price_changed', $this->errorCode());
        $this->postJson($venice, $sale);
        self::assertResponseIsSuccessful();
        $this->postJson($venice, $sale);
        self::assertSame($price, $this->json()['receipt']['total']);
        self::assertSame($board['purse'] + $price, $this->json()['board']['purse']);
        self::assertSame(['shrieking-eels' => 4], $this->json()['board']['hold']);
        self::assertSame($stock + 3, $this->json()['board']['stock']['fresh-fish']);

        self::assertSame([], static::getContainer()->get(\App\Economy\LedgerAudit::class)->checkAll());
    }

    public function testRequiresSignIn(): void
    {
        $this->postJson('/api/v1/movement/join', ['sceneId' => 'sea:mediterranean', 'hullId' => 'hero-merchant']);
        self::assertResponseStatusCodeSame(401);
        $this->postJson('/api/v1/movement/sync', ['epoch' => 1]);
        self::assertResponseStatusCodeSame(401);
    }

    public function testJoinSpawnsAtTheChartSpawnAtRest(): void
    {
        $user = $this->user('Grace O Malley');
        $join = $this->join($user);
        self::assertResponseIsSuccessful();
        self::assertSame(self::T0, $join['serverTimeMs']);
        self::assertSame(1, $join['epoch']);
        self::assertSame(self::T0 + 50000, $join['leaseUntilMs']);
        self::assertSame(3000, $join['nextPollMs']);
        $plan = self::arr($join['plan']);
        self::assertSame(1, $plan['v']);
        self::assertSame($this->actorId($user), $plan['actorId']);
        self::assertNotSame($user->getId(), $plan['actorId'], 'The actor id is not the account id.');
        self::assertSame('sea:mediterranean', $plan['sceneId']);
        self::assertSame(1, $plan['epoch']);
        self::assertSame(self::T0, $plan['t0']);
        $spawn = self::getContainer()->get(MovementData::class)->spawn();
        self::assertEquals($spawn->rounded()->toArray(), $plan['start']);
        self::assertSame(self::T0 + 30000, $plan['endMs']);
        self::assertSame('open', $plan['end']);
        self::assertEquals(['rev' => 0, 'fromDeg' => 315, 'kn' => 12, 'sea' => 'breeze', 'source' => 'fallback', 'stale' => true], $plan['wind']);
        self::assertEquals(Intent::hold($spawn->h)->toArray(), $plan['intent']);
    }

    public function testAnotherCaptainEvaluatesTheSamePlan(): void
    {
        $a = $this->user('Anne Bonny');
        $b = $this->user('Mary Read');
        $epochA = self::int($this->join($a)['epoch']);
        $epochB = self::int($this->join($b)['epoch']);

        $this->clock->sleep(1.25);
        $this->intent($a, $epochA, 1, 90, 'full');
        self::assertResponseIsSuccessful();
        $accepted = $this->json();
        self::assertSame('accepted', $accepted['outcome']);
        $planA = self::arr($accepted['plan']);
        self::assertSame(self::T0 + 1250, $planA['t0']);
        self::assertSame(2, $planA['rev']);

        $this->clock->sleep(4.5);
        $sync = $this->sync($b, $epochB);
        self::assertResponseIsSuccessful();
        $now = self::int($sync['serverTimeMs']);
        $roster = self::arr($sync['roster']);
        self::assertCount(1, $roster);
        $entry = self::arr($roster[0]);
        self::assertSame(['actorId', 'kind', 'name', 'hullId', 'plan'], array_keys($entry), 'A captain with a live lease is not away: no away key.');
        self::assertSame($this->actorId($a), $entry['actorId']);
        self::assertSame('captain', $entry['kind']);
        self::assertSame('Anne Bonny', $entry['name']);
        self::assertSame('hero-merchant', $entry['hullId']);
        $remote = self::arr($entry['plan']);
        self::assertArrayNotHasKey('intent', $remote, 'Other captains never see the intent.');
        unset($planA['intent']);
        self::assertSame($planA, $remote);
        self::assertStringNotContainsString('@example.test', (string) $this->client->getResponse()->getContent());

        $own = self::arr($this->sync($a, $epochA)['plan']);
        self::assertEquals(self::evaluate($own, $now), self::evaluate($remote, $now));
        self::assertTrue(self::evaluate($remote, $now)->moving);
    }

    public function testLiveContactStopsOnlyTheApproachingPlanAndAllowsRecovery(): void
    {
        $me = $this->user('Livia');
        $other = $this->user('Marco');
        $this->seed($me, 377202, 66792, self::T0 + 50000);
        $this->seed($other, 377202, 66872, self::T0 + 50000);
        $before = $this->db()->fetchAssociative('SELECT * FROM movement_actor WHERE user_id = ?', [$other->getId()]);
        $this->intent($me, 1, 1, 0, 'full', true);
        self::assertResponseIsSuccessful();
        $plan = self::arr($this->json()['plan']);
        self::assertSame('contact', $plan['end']);
        $impact = self::int($plan['endMs']);
        $end = self::evaluate($plan, $impact);
        self::assertEqualsWithDelta(66842, $end->z, 0.5);
        self::assertSame(0.0, $end->v);
        self::assertSame($before, $this->db()->fetchAssociative('SELECT * FROM movement_actor WHERE user_id = ?', [$other->getId()]));
        $this->clock->sleep(($impact - self::T0) / 1000 + 0.1);
        self::assertEquals($plan, $this->sync($me, 1)['plan']);
        $this->intent($me, 1, 2, 120, 'furled');
        $turn = self::arr($this->json()['plan']);
        self::assertSame('open', $turn['end']);
        self::assertEquals($end->rounded()->toArray(), $turn['start']);
        self::assertGreaterThan(1.0, self::evaluate($turn, $impact + 25000)->h);
        $this->clock->sleep(25);
        $this->intent($me, 1, 3, 120, 'full', true);
        $free = self::arr($this->json()['plan']);
        self::assertLessThan($end->z - 10, self::evaluate($free, $impact + 35000)->z);
        self::assertSame($before, $this->db()->fetchAssociative('SELECT * FROM movement_actor WHERE user_id = ?', [$other->getId()]));
    }

    public function testAContactForecastClearsWhenTheOtherShipLeaves(): void
    {
        $me = $this->user('Rosa');
        $other = $this->user('Pietro');
        $this->seed($me, 377202, 66792, self::T0 + 50000);
        $this->seed($other, 377202, 66872, self::T0 + 50000);
        $this->intent($me, 1, 1, 0, 'full', true);
        $contact = self::arr($this->json()['plan']);
        self::assertSame('contact', $contact['end']);
        $this->clock->sleep(1);
        $this->leave($other);
        $this->clock->sleep(2);
        $clear = self::arr($this->sync($me, 1)['plan']);
        self::assertSame('open', $clear['end']);
        self::assertGreaterThan($contact['endMs'], $clear['endMs']);
        self::assertEquals(self::evaluate($contact, self::T0 + 3000)->rounded()->toArray(), $clear['start']);
    }

    public function testOvertakingAScheduledMerchantChecksTheBrigAtItsMovingStern(): void
    {
        $shipping = self::getContainer()->get(Shipping::class);
        $data = self::getContainer()->get(MovementData::class);
        // The Burano provisioner is on a straight southeast run at this clock time.
        $traffic = $shipping->nearbyFleet($data->spawn(), self::T0);
        $found = array_values(array_filter($traffic, static fn (array $candidate): bool => 72084 === $candidate['ship']['id']));
        self::assertCount(1, $found);
        ['lane' => $lane, 'ship' => $ship] = $found[0];
        $merchant = $shipping->position($lane, $ship, self::T0);
        $h = deg2rad($merchant['heading']);
        $me = $this->user('Luca');
        $this->seed($me, $merchant['x'] - 85 * sin($h), $merchant['z'] - 85 * cos($h), self::T0 + 50000, $h);
        $this->intent($me, 1, 1, $merchant['heading'], 'full');
        self::assertResponseIsSuccessful();
        $plan = self::arr($this->json()['plan']);
        self::assertSame('contact', $plan['end']);
        $impact = self::int($plan['endMs']);
        $end = self::evaluate($plan, $impact);
        $other = $shipping->position($lane, $ship, $impact);
        $target = $data->hull($ship['hullId']);
        self::assertNotNull($target);
        self::assertGreaterThan(10, hypot($other['x'] - $merchant['x'], $other['z'] - $merchant['z']));
        self::assertEqualsWithDelta(15 + $target->capsuleLengthM / 2, hypot($other['x'] - $end->x, $other['z'] - $end->z), 0.3);
        $this->clock->sleep(($impact - self::T0) / 1000 + 3);
        $released = self::arr($this->sync($me, 1)['plan']);
        self::assertGreaterThan($impact, $released['t0']);
        self::assertEquals($end->rounded()->toArray(), $released['start']);
        self::assertGreaterThan(0, self::evaluate($released, self::int($released['t0']) + 1000)->v);
    }

    public function testRepeatedSequenceIsStaleAndWritesNothing(): void
    {
        $user = $this->user('Jean Lafitte');
        $epoch = self::int($this->join($user)['epoch']);
        $this->clock->sleep(1);
        $this->intent($user, $epoch, 1, 120, 'reefed');
        $plan = self::arr($this->json()['plan']);

        $this->clock->sleep(1);
        foreach ([1, 0] as $seq) {
            $this->intent($user, $epoch, $seq, 300, 'full');
            self::assertResponseIsSuccessful();
            self::assertSame('stale', $this->json()['outcome']);
            self::assertSame($plan, $this->json()['plan']);
        }
        $this->intent($user, $epoch, 2, 300, 'full', true);
        self::assertSame('accepted', $this->json()['outcome']);
        self::assertSame(self::int($plan['rev']) + 1, self::arr($this->json()['plan'])['rev']);
        self::assertEquals(['seq' => 2, 'headingDeg' => 300, 'sails' => 'full', 'rowing' => true], self::arr($this->json()['plan'])['intent']);
    }

    public function testRejectsBadBodiesUnknownScenesAndHulls(): void
    {
        $user = $this->user('Edward Low');
        $this->client->loginUser($user);
        $this->postJson('/api/v1/movement/sync', ['epoch' => 1]);
        self::assertResponseStatusCodeSame(409);
        self::assertSame('not_joined', $this->errorCode());

        $this->postJson('/api/v1/movement/join', ['sceneId' => 'sea:lab-region', 'hullId' => 'hero-merchant']);
        self::assertResponseStatusCodeSame(422);
        self::assertSame('scene_unknown', $this->errorCode());
        $this->postJson('/api/v1/movement/join', ['sceneId' => 'port:gn-3164603', 'hullId' => 'hero-merchant']);
        self::assertSame('scene_unknown', $this->errorCode());
        $this->postJson('/api/v1/movement/join', ['sceneId' => 'sea:mediterranean', 'hullId' => 'galleon']);
        self::assertResponseStatusCodeSame(422);
        self::assertSame('hull_unknown', $this->errorCode());
        $this->postJson('/api/v1/movement/join', ['sceneId' => 'sea:mediterranean', 'hullId' => '../ships/hero-merchant']);
        self::assertSame('validation_failed', $this->errorCode());

        $epoch = self::int($this->join($user, 'lateen-coaster')['epoch']);
        foreach ([
            ['headingDeg' => 361],
            ['headingDeg' => -1],
            ['sails' => 'spinnaker'],
            ['seq' => -1],
            ['headingDeg' => 'east'],
            ['epoch' => 0],
        ] as $bad) {
            $this->postJson('/api/v1/movement/intent', [...['epoch' => $epoch, 'seq' => 1, 'headingDeg' => 90, 'sails' => 'full', 'rowing' => false], ...$bad]);
            self::assertResponseStatusCodeSame(422);
            self::assertSame('validation_failed', $this->errorCode(), (string) json_encode($bad));
        }
    }

    public function testSecondJoinSupersedesTheFirstTab(): void
    {
        $user = $this->user('Bartholomew Roberts');
        $first = self::int($this->join($user)['epoch']);
        $this->clock->sleep(1);
        $this->intent($user, $first, 1, 90, 'full');
        $old = self::arr($this->json()['plan']);

        $this->clock->sleep(6);
        $second = $this->join($user);
        self::assertSame(2, $second['epoch']);
        $plan = self::arr($second['plan']);
        self::assertEquals(self::evaluate($old, self::T0 + 7000)->rounded()->toArray(), $plan['start'], 'The new tab takes over where the ship is.');
        self::assertEquals(['seq' => 0, 'headingDeg' => 90, 'sails' => 'full', 'rowing' => false], $plan['intent'], 'A live lease carries the intent over.');

        $this->sync($user, $first);
        self::assertResponseStatusCodeSame(409);
        self::assertSame('superseded', $this->errorCode());
        $this->intent($user, $first, 2, 180, 'full');
        self::assertSame('superseded', $this->errorCode());
        $this->sync($user, 2);
        self::assertResponseIsSuccessful();
        $this->intent($user, 2, 1, 180, 'full');
        self::assertSame('accepted', $this->json()['outcome'], 'The sequence restarts on each join.');
    }

    public function testExpiredLeaseRejoinsFromTheFrozenPose(): void
    {
        $user = $this->user('Calico Jack');
        $epoch = self::int($this->join($user)['epoch']);
        $this->intent($user, $epoch, 1, 150, 'full');
        $old = self::arr($this->json()['plan']);
        self::assertSame(self::T0 + 30000, $old['endMs']);

        $this->clock->sleep(55);
        $this->sync($user, $epoch);
        self::assertResponseStatusCodeSame(409);
        self::assertSame('lease_expired', $this->errorCode());

        $this->clock->sleep(100);
        $join = $this->join($user);
        self::assertSame(2, $join['epoch']);
        $plan = self::arr($join['plan']);
        $frozen = self::evaluate($old, min(self::int($old['endMs']), self::T0 + 50000));
        self::assertEquals((new Pose($frozen->x, $frozen->z, $frozen->h, 0.0))->rounded()->toArray(), $plan['start']);
        self::assertEquals(self::evaluate($old, self::T0 + 30000)->rounded()->toArray(), $plan['start'], 'Not past the end of the old plan.');
        self::assertSame('furled', self::arr($plan['intent'])['sails'], 'After the lease the ship holds its heading under furled sails.');
    }

    public function testSyncRenewsTheLeaseAndReissuesOnlyNearThePlanEnd(): void
    {
        $user = $this->user('Stede Bonnet');
        $join = $this->join($user);
        $epoch = self::int($join['epoch']);
        $rev = self::int(self::arr($join['plan'])['rev']);

        $this->clock->sleep(3);
        $sync = $this->sync($user, $epoch);
        self::assertSame($rev, self::arr($sync['plan'])['rev'], 'Early sync only reads.');
        self::assertSame(self::T0 + 50000, $sync['leaseUntilMs']);
        self::assertEquals(['rev' => 0, 'fromDeg' => 315, 'kn' => 12, 'sea' => 'breeze', 'source' => 'fallback', 'stale' => true], $sync['wind']);

        $this->clock->sleep(8);
        $sync = $this->sync($user, $epoch);
        self::assertSame($rev, self::arr($sync['plan'])['rev']);
        self::assertSame(self::T0 + 50000, $sync['leaseUntilMs'], 'No heartbeat before leaseHeartbeatMs.');

        $this->clock->sleep(8);
        $sync = $this->sync($user, $epoch);
        $plan = self::arr($sync['plan']);
        self::assertSame($rev + 1, $plan['rev'], 'Reissued within renewWithinMs of the plan end.');
        self::assertSame(self::T0 + 19000, $plan['t0']);
        self::assertSame(self::T0 + 19000 + 50000, $sync['leaseUntilMs'], 'The reissue renews the lease.');
        self::assertSame(self::T0 + 49000, $plan['endMs']);
    }

    public function testAShipStoppedAtTheCoastOnlyRenewsItsLease(): void
    {
        $user = $this->user('Anne Bonny');
        $intent = new Intent(3, 0, 'full', false);
        $this->store($user, static fn (int $id): array => [
            'scene_id' => 'sea:mediterranean', 'hull_id' => 'hero-merchant', 'join_id' => '', 'load_permille' => 0, 'epoch' => 1, 'revision' => 5,
            'intent_seq' => 3, 'intent' => $intent,
            'plan' => new Plan($id, 'sea:mediterranean', 1, 5, self::T0, new Pose(0, -1470, 0, 0), [], self::T0, CoastGuard::COAST, ['rev' => 1, 'fromDeg' => 244, 'kn' => 13, 'sea' => 'breeze'], $intent),
            'anchored' => false, 'cast_ms' => null, 'fish_ready_ms' => null, 'plan_end_ms' => self::T0, 'lease_until_ms' => self::T0 + 50000, 'lease_renewed_ms' => self::T0, 'updated_at_ms' => self::T0,
        ]);

        $this->clock->sleep(10);
        $sync = $this->sync($user, 1);
        self::assertSame(5, self::arr($sync['plan'])['rev'], 'Not reissued.');
        self::assertSame(self::T0 + 50000, $sync['leaseUntilMs']);

        $this->clock->sleep(11);
        $sync = $this->sync($user, 1);
        self::assertSame(5, self::arr($sync['plan'])['rev'], 'Still not reissued.');
        self::assertSame(self::T0 + 21000 + 50000, $sync['leaseUntilMs'], 'Heartbeat after leaseHeartbeatMs.');
    }

    public function testARetriedJoinWithTheSameJoinIdReplaysTheEpoch(): void
    {
        $user = $this->user('Jeanne de Clisson');
        $first = $this->join($user, joinId: 'tab-aaaaaaaa');
        $this->intent($user, self::int($first['epoch']), 1, 90, 'full');
        $accepted = self::arr($this->json()['plan']);

        $this->clock->sleep(1);
        $again = $this->join($user, joinId: 'tab-aaaaaaaa');
        self::assertResponseIsSuccessful();
        self::assertSame($first['epoch'], $again['epoch'], 'No new epoch for a duplicate join.');
        self::assertEquals($accepted, $again['plan'], 'The current plan, with the accepted intent.');

        $this->intent($user, self::int($first['epoch']), 2, 120, 'full');
        self::assertSame('accepted', $this->json()['outcome'], 'The tab keeps its epoch.');
    }

    public function testAnAutomaticRejoinCannotTakeTheShipFromANewerTab(): void
    {
        $user = $this->user('Sayyida al Hurra');
        $a = $this->join($user, joinId: 'tab-aaaaaaaa');
        $b = $this->join($user, joinId: 'tab-bbbbbbbb');
        self::assertSame(self::int($a['epoch']) + 1, $b['epoch'], 'A fresh tab takes over.');

        $this->join($user, joinId: 'tab-aaaaaaaa', resumeEpoch: self::int($a['epoch']));
        self::assertResponseStatusCodeSame(409);
        self::assertSame('superseded', $this->errorCode());

        $this->sync($user, self::int($b['epoch']));
        self::assertResponseIsSuccessful();
    }

    public function testALateDuplicateJoinAfterTheLeaseDoesNotSupersedeItsOwnTab(): void
    {
        $user = $this->user('Grace Darling');
        $a = $this->join($user, joinId: 'tab-aaaaaaaa');
        $this->clock->sleep(55);
        $late = $this->join($user, joinId: 'tab-aaaaaaaa');
        self::assertResponseIsSuccessful();
        self::assertSame($a['epoch'], $late['epoch'], 'Replayed, not a new epoch.');
        self::assertLessThanOrEqual(self::int($late['serverTimeMs']), self::int($late['leaseUntilMs']), 'The replay shows the dead lease.');

        $this->sync($user, self::int($a['epoch']));
        self::assertSame('lease_expired', $this->errorCode(), 'Not superseded: the tab re-joins with resumeEpoch.');
    }

    public function testAnAutomaticRejoinAfterTheLeaseStartsANewEpoch(): void
    {
        $user = $this->user('Mary Read');
        $a = $this->join($user, joinId: 'tab-aaaaaaaa');
        $this->clock->sleep(55);
        $again = $this->join($user, joinId: 'tab-aaaaaaaa', resumeEpoch: self::int($a['epoch']));
        self::assertResponseIsSuccessful();
        self::assertSame(self::int($a['epoch']) + 1, $again['epoch']);
    }

    public function testRosterKeepsNearbyCaptainsAndShipsLeftAtSea(): void
    {
        $me = $this->user('Zheng Yi Sao');
        $near = $this->user('Rachel Wall');
        $far = $this->user('Hayreddin Barbarossa');
        $gone = $this->user('Thomas Tew');
        $epoch = self::int($this->join($me)['epoch']);
        $this->join($near);
        $this->seed($far, 3000, -3000, self::T0 + 35000);
        $this->seed($gone, -234155, 826587, self::T0 - 1);

        $sync = $this->sync($me, $epoch);
        self::assertSame([$this->actorId($near)], array_map(static fn (mixed $e): mixed => self::arr($e)['actorId'], self::arr($sync['roster'])));

        // A registered captain's ship stays on the sea after leaving, marked away.
        $this->leave($near);
        $this->clock->sleep(1);
        $roster = self::arr($this->sync($me, $epoch)['roster']);
        self::assertCount(1, $roster);
        self::assertSame($this->actorId($near), self::arr($roster[0])['actorId'], 'Away ships keep their movement actor id.');
        self::assertSame('captain', self::arr($roster[0])['kind']);
        self::assertTrue(self::arr($roster[0])['away']);
    }

    public function testARosterReadOpensABoundedNumberOfPlans(): void
    {
        $me = $this->user('Grace O’Malley');
        $near = $this->user('Rachel Wall');
        $this->seed($me, 3000, -3000, self::T0 + 35000);
        $this->seed($near, 3100, -3000, self::T0 + 35000);
        // Ships far off with longer leases come first in the scan. Copies of one row need no accounts.
        $copy = fn (int $from, int $to): int|string => $this->db()->executeStatement(
            "INSERT INTO movement_actor (guest_key, guest_label, scene_id, hull_id, join_id, load_permille, epoch, revision, intent_seq, intent, plan, plan_end_ms, lease_until_ms, lease_renewed_ms, updated_at_ms)
             SELECT MD5(seq), 'Guest', scene_id, hull_id, '', 0, 1, 1, 0, intent, JSON_SET(plan, '$.start.x', 200000), plan_end_ms, ? + seq, lease_renewed_ms, updated_at_ms
             FROM movement_actor JOIN seq_{$from}_to_{$to} WHERE id = ?",
            [self::T0 + 40000, $this->actorId($near)],
        );
        /** @var MovementStore $store */
        $store = static::getContainer()->get(MovementStore::class);
        $found = fn (): array => [
            array_column($store->liveInScene('sea:mediterranean', self::T0, $this->actorId($me), new Pose(3000, -3000, 0, 0), 1000), 'actorId'),
            \count(iterator_to_array($store->contactPlans('sea:mediterranean', self::T0, $this->actorId($me), false, new Pose(3000, -3000, 0, 0), 1000), false)),
        ];

        $copy(1, MovementStore::CANDIDATE_LIMIT + 1);
        self::assertSame([[$this->actorId($near)], 1], $found(), 'Distant ships take no place on the roster.');
        $copy(MovementStore::CANDIDATE_LIMIT + 2, MovementStore::SCAN_LIMIT);
        self::assertSame([[], 0], $found(), 'The scan stops at its bound.');
    }

    public function testLeaveStopsTheShipAndTakesItOffline(): void
    {
        $a = $this->user('Samuel Bellamy');
        $b = $this->user('Edward England');
        $epochA = self::int($this->join($a)['epoch']);
        $epochB = self::int($this->join($b)['epoch']);
        $this->intent($a, $epochA, 1, 90, 'full');
        $plan = self::arr($this->json()['plan']);
        self::assertCount(1, self::arr($this->sync($b, $epochB)['roster']));

        $this->clock->sleep(5);
        $this->client->loginUser($a);
        $this->postJson('/api/v1/movement/leave', ['epoch' => $epochA]);
        self::assertResponseIsSuccessful();
        self::assertSame(['serverTimeMs' => self::T0 + 5000], $this->json());

        $roster = self::arr($this->sync($b, $epochB)['roster']);
        self::assertCount(1, $roster, 'The ship stays where it stopped, visible to others.');
        $entry = self::arr($roster[0]);
        self::assertTrue($entry['away']);
        self::assertSame([], self::arr($entry['plan'])['legs'], 'Held at rest.');
        $this->sync($a, $epochA);
        self::assertSame('lease_expired', $this->errorCode());

        $this->clock->sleep(20);
        $join = $this->join($a);
        $at = self::evaluate($plan, self::T0 + 5000);
        self::assertEquals((new Pose($at->x, $at->z, $at->h, 0.0))->rounded()->toArray(), self::arr($join['plan'])['start'], 'The ship stayed where it left.');
    }

    /** @return array<string, mixed> */
    private function join(User $user, string $hull = 'hero-merchant', ?string $joinId = null, ?int $resumeEpoch = null): array
    {
        $this->client->loginUser($user);
        $this->postJson('/api/v1/movement/join', array_filter(['sceneId' => 'sea:mediterranean', 'hullId' => $hull, 'joinId' => $joinId, 'resumeEpoch' => $resumeEpoch], static fn (mixed $v): bool => null !== $v));

        return $this->json();
    }

    private function intent(User $user, int $epoch, int $seq, float $headingDeg, string $sails, bool $rowing = false): void
    {
        $this->client->loginUser($user);
        $this->postJson('/api/v1/movement/intent', ['epoch' => $epoch, 'seq' => $seq, 'headingDeg' => $headingDeg, 'sails' => $sails, 'rowing' => $rowing]);
    }

    /** @return array<string, mixed> */
    private function sync(User $user, int $epoch): array
    {
        $this->client->loginUser($user);
        $this->postJson('/api/v1/movement/sync', ['epoch' => $epoch]);

        return $this->json();
    }

    private function leave(User $user): void
    {
        $this->client->loginUser($user);
        $this->postJson('/api/v1/movement/leave', ['epoch' => 1]);
        self::assertResponseIsSuccessful();
    }

    /** Stores a captain at rest at (x, z), as if it had sailed there. */
    private function seed(User $user, float $x, float $z, int $leaseUntilMs, float $h = 0): void
    {
        $intent = Intent::hold($h);
        $this->store($user, static fn (int $id): array => [
            'scene_id' => 'sea:mediterranean', 'hull_id' => 'hero-merchant', 'join_id' => '', 'load_permille' => 0, 'epoch' => 1, 'revision' => 1,
            'intent_seq' => 0, 'intent' => $intent,
            'plan' => new Plan($id, 'sea:mediterranean', 1, 1, self::T0, new Pose($x, $z, $h, 0), [], self::T0, 'open', ['rev' => 1, 'fromDeg' => 244, 'kn' => 13, 'sea' => 'breeze'], $intent),
            'anchored' => false, 'cast_ms' => null, 'fish_ready_ms' => null, 'plan_end_ms' => self::T0, 'lease_until_ms' => $leaseUntilMs, 'lease_renewed_ms' => self::T0, 'updated_at_ms' => self::T0,
        ]);
    }

    /**
     * Writes a captain's movement row directly, as if it had sailed there.
     *
     * @param callable(int): array{scene_id: string, hull_id: string, join_id: string, load_permille: int, epoch: int, revision: int, intent_seq: int, intent: Intent, plan: Plan, anchored:bool,cast_ms:int|null,fish_ready_ms:int|null,plan_end_ms: int, lease_until_ms: int, lease_renewed_ms: int, updated_at_ms: int} $make
     */
    private function store(User $user, callable $make): void
    {
        /** @var MovementStore $store */
        $store = static::getContainer()->get(MovementStore::class);
        /** @var CaptainRoster $roster */
        $roster = static::getContainer()->get(CaptainRoster::class);
        $store->withLockedRow(Actor::captain((int) $user->getId(), $roster->ensureActive((int) $user->getId())), static function (?array $row, int $id) use ($store, $user, $make): void {
            $store->save(['id' => $id, 'user_id' => (int) $user->getId(), 'guest_key' => null, 'guest_label' => null, 'removed_at_ms' => null, ...$make($id)]);
        }, create: true);
    }

    private function actorId(User $user): int
    {
        return (int) $this->db()->fetchOne('SELECT id FROM movement_actor WHERE user_id = ?', [$user->getId()]);
    }

    /**
     * Evaluates a plan as a browser would, from its JSON.
     *
     * @param array<array-key, mixed> $plan
     */
    private static function evaluate(array $plan, int $tMs): Pose
    {
        $s = self::arr($plan['start']);
        $legs = array_map(static function (mixed $l): Leg {
            $l = self::arr($l);

            return new Leg(self::int($l['ms']), (float) $l['w'], (float) $l['vt'], (float) $l['tau'], (float) $l['s']);
        }, array_values(self::arr($plan['legs'])));

        return Trajectory::evaluate(self::int($plan['t0']), new Pose((float) $s['x'], (float) $s['z'], (float) $s['h'], (float) $s['v']), $legs, $tMs);
    }

    /** @return array<array-key, mixed> */
    private static function arr(mixed $value): array
    {
        self::assertIsArray($value);

        return $value;
    }

    private static function int(mixed $value): int
    {
        self::assertIsInt($value);

        return $value;
    }
}
