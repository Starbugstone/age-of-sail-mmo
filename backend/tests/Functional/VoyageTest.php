<?php

declare(strict_types=1);

namespace App\Tests\Functional;

use App\Captain\CaptainRoster;
use App\Entity\User;
use App\Movement\Actor;
use App\Movement\Intent;
use App\Movement\Leg;
use App\Movement\MovementData;
use App\Movement\MovementException;
use App\Movement\MovementService;
use App\Movement\MovementStore;
use App\Movement\MovementWind;
use App\Movement\Plan;
use App\Movement\Pose;
use App\Movement\Sailing;
use App\Movement\Trajectory;
use App\Movement\VoyageCheckpoint;
use App\Movement\VoyageCourse;
use App\Movement\VoyageEvaluator;
use App\Movement\VoyageStore;
use App\Weather\RegionalWeather;
use App\Weather\WeatherRefresher;
use Symfony\Bridge\Doctrine\Middleware\Debug\DebugDataHolder;
use Symfony\Component\Clock\ClockInterface;
use Symfony\Component\Clock\Test\ClockSensitiveTrait;

/**
 * Voyages that continue while the captain is offline (docs/movement-sync.md#offline-voyages).
 * Routes start in open Ionian water, where the fallback wind (315°, 12 kn) applies: the test
 * database has no weather publication unless a test refreshes it.
 *
 * @phpstan-import-type VoyageRow from VoyageStore
 */
final class VoyageTest extends WebCase
{
    use ClockSensitiveTrait;

    private const T0 = 1797163200000;
    private const MINUTE = 60_000;
    private const HOUR = 3_600_000;

    /** Open water, 30 km or more from any coast. */
    private const IONIAN = [219300.0, -55660.0];

    /** About 242.9 km south-east of IONIAN: a passage just under 3 h under full sail. */
    private const THREE_HOURS = ['x' => 369646.0, 'z' => -246343.0];

    private const IONIAN_WAYPOINT = ['x' => 219300.0, 'z' => -55660.0];

    /** Tyrrhenian water west of Calabria; downwind of the fallback wind, routes east are fast. */
    private const TYRRHENIAN = [30000.0, 60000.0];

    private ClockInterface $clock;

    protected function setUp(): void
    {
        parent::setUp();
        $this->clock = static::mockTime('2026-12-13 12:00:00 UTC');
    }

    public function testTrollingHaulChangesThePilotLoadAndSurvivesRejoin(): void
    {
        $owner = $this->user('Swordfish skipper');
        $epoch = $this->atSea($owner, -186846, 802618);
        $actor = $this->actorId($owner);
        $this->setVoyage($owner, $epoch, [['x' => -170179, 'z' => 794825]]);
        self::assertResponseIsSuccessful();
        $this->clock->sleep(15);
        $order = ['commodity' => 'fresh-fish', 'units' => 1, 'epoch' => $epoch, 'side' => 'cast', 'commandId' => 'trolling-cast-01'];
        $this->postJson('/api/v1/markets/gn-3174742', $order);
        self::assertResponseIsSuccessful();
        for ($i = 0; $i < 9; ++$i) {
            $this->clock->sleep(10);
            $this->sync($owner, $epoch);
        }
        $this->postJson('/api/v1/markets/gn-3174742', [...$order, 'side' => 'haul', 'commandId' => 'trolling-haul-01']);
        self::assertResponseIsSuccessful();
        $course = $this->course($owner);
        self::assertSame(2, $course->rev);
        self::assertGreaterThan(0, $course->loadPermille);
        self::assertSame($course->loadPermille, (int) $this->db()->fetchOne('SELECT load_permille FROM movement_actor WHERE id = ?', [$actor]));
        $this->clock->sleep(90);
        $joined = $this->join($owner);
        $expected = $this->evaluator()->at($course, VoyageCheckpoint::start($course), $course->t0 + 90000);
        self::assertSame($expected->pose->toArray(), self::arr(self::arr($joined['plan'])['start']));
    }

    public function testAnUnobservedTrollingExcursionCannotPreserveSoakTime(): void
    {
        $owner = $this->user('Trolling captain');
        $epoch = $this->atSea($owner, -186846, 802618);
        $actor = $this->actorId($owner);
        $this->db()->update('movement_actor', ['cast_ms' => self::T0, 'cast_ground' => 'lane-venice-istria'], ['id' => $actor]);
        $this->setVoyage($owner, $epoch, [['x' => -186846, 'z' => 799618], ['x' => -186846, 'z' => 802618]]);
        self::assertResponseIsSuccessful();
        self::assertSame(self::T0, (int) $this->db()->fetchOne('SELECT cast_ms FROM movement_actor WHERE id = ?', [$actor]));
        $this->clock->sleep(3600);
        $join = $this->join($owner);
        self::assertSame('arrived', self::arr($join['voyage'])['status']);
        self::assertNull($this->db()->fetchOne('SELECT cast_ms FROM movement_actor WHERE id = ?', [$actor]));
    }

    public function testCargoSeizureStartsANewCourseAtTheOldPilotPose(): void
    {
        $owner = $this->user('Loaded trader');
        $epoch = self::int($this->join($owner)['epoch']);
        $actor = $this->actorId($owner);
        $captain = (int) $this->db()->fetchOne('SELECT captain_id FROM movement_actor WHERE id = ?', [$actor]);
        $this->postJson('/api/v1/markets/gn-3164603', ['commodity' => 'grain', 'units' => 5, 'side' => 'buy', 'maxTotal' => 1500, 'epoch' => $epoch, 'commandId' => 'load-before-passage']);
        self::assertResponseIsSuccessful();
        $this->moveToIonian($actor);
        $this->setVoyage($owner, $epoch, [self::THREE_HOURS]);
        self::assertResponseIsSuccessful();
        $old = $this->course($owner);
        $this->clock->sleep(8);
        $then = self::T0 + 8000;
        $expected = $this->evaluator()->at($old, VoyageCheckpoint::start($old), $then);
        $container = static::getContainer();
        $store = $container->get(\App\Captain\CaptainStore::class);
        $locked = $store->lock($captain, (int) $owner->getId());
        self::assertNotNull($locked);
        $state = $store->loadLocked($locked, 'Loaded trader');
        $loss = $container->get(\App\Faction\TollRules::class)->seizure($state->hold, 'Pirates');
        $container->get(\App\Market\MarketService::class)->settleToll($state, $loss, \App\Economy\CommandKey::of('server:toll:test', 'toll', []), $this->clock->now());
        $course = $this->course($owner);
        self::assertSame($old->rev + 1, $course->rev);
        self::assertSame($then, $course->t0);
        self::assertSame($expected->pose->toArray(), $course->start->toArray());
        self::assertLessThan($old->loadPermille, $course->loadPermille);
        self::assertSame($course->loadPermille, (int) $this->db()->fetchOne('SELECT load_permille FROM movement_actor WHERE id = ?', [$actor]));
        $this->clock->sleep(900);
        $joined = $this->join($owner);
        $expected = $this->evaluator()->at($course, VoyageCheckpoint::start($course), $then + 900000);
        self::assertSame($expected->pose->toArray(), self::arr(self::arr($joined['plan'])['start']));
    }

    public function testAThreeHourVoyageIsWhereTheTimeAwayPutsIt(): void
    {
        $user = $this->user('Zheng Yi Sao');
        $epoch = $this->atSea($user, ...self::IONIAN);
        $set = $this->setVoyage($user, $epoch, [self::THREE_HOURS]);
        self::assertResponseIsSuccessful();
        $voyage = self::arr($set['voyage']);
        self::assertSame('sailing', $voyage['status']);
        self::assertSame(1, $voyage['rev']);
        self::assertSame(0, $voyage['currentIndex']);
        $eta = self::int($voyage['remainingSeconds']);
        self::assertGreaterThan(2 * 3600 + 55 * 60, $eta);
        self::assertLessThan(3 * 3600, $eta);
        $t0 = self::int($set['serverTimeMs']);
        self::assertSame($t0, self::arr($set['plan'])['t0']);
        $this->leave($user, $epoch);

        // 2.5 h later: about half an hour to go, exactly where the voyage's own legs put it.
        $this->clock->sleep(2.5 * 3600);
        $join = $this->join($user);
        $epoch = self::int($join['epoch']);
        $voyage = self::arr($join['voyage']);
        self::assertSame('sailing', $voyage['status']);
        self::assertEqualsWithDelta(30 * 60, self::int($voyage['remainingSeconds']), 60, 'About 30 minutes still to sail.');
        self::assertGreaterThan(0.8, $voyage['progress']);
        self::assertEqualsWithDelta(242_900 * 2.5 / 3, (float) $voyage['distanceSailedM'], 3_000, 'Sailed while away.');
        $plan = self::arr($join['plan']);
        self::assertSame($t0 + (int) (2.5 * self::HOUR), $plan['t0'], 'The plan of the current 30 s step.');
        $expected = $this->evaluator()->at($this->course($user), VoyageCheckpoint::start($this->course($user)), $t0 + (int) (2.5 * self::HOUR));
        self::assertSame($expected->pose->toArray(), self::arr($plan['start']), 'The same pose, to the bit, as an evaluation from the start.');
        self::assertGreaterThan(3, self::evaluate($plan, $t0 + (int) (2.5 * self::HOUR))->v);
        $this->leave($user, $epoch);

        // 3 h after setting it: arrived at the waypoint, at rest, sails furled.
        $this->clock->sleep(0.5 * 3600);
        $join = $this->join($user);
        $epoch = self::int($join['epoch']);
        $voyage = self::arr($join['voyage']);
        self::assertSame('arrived', $voyage['status']);
        self::assertSame(0, $voyage['remainingSeconds']);
        self::assertEquals(1, $voyage['progress']);
        $arrivedAt = self::int($voyage['arrivedAtMs']);
        self::assertEqualsWithDelta($t0 + $eta * 1000, $arrivedAt, 60_000, 'The first estimate was right to the minute.');
        self::assertLessThanOrEqual($t0 + 3 * self::HOUR, $arrivedAt);
        $plan = self::arr($join['plan']);
        $at = self::arr($plan['start']);
        self::assertLessThanOrEqual(40.0, hypot((float) $at['x'] - self::THREE_HOURS['x'], (float) $at['z'] - self::THREE_HOURS['z']));
        self::assertEquals(0, $at['v']);
        self::assertSame([], $plan['legs']);
        self::assertSame('arrived', $plan['end']);
        self::assertSame('furled', self::arr($plan['intent'])['sails']);
        $this->leave($user, $epoch);

        // 5 h after: still at the waypoint, still at rest.
        $this->clock->sleep(2 * 3600);
        $join = $this->join($user);
        $voyage = self::arr($join['voyage']);
        self::assertSame('arrived', $voyage['status']);
        self::assertSame($arrivedAt, $voyage['arrivedAtMs']);
        $later = self::arr(self::arr($join['plan'])['start']);
        self::assertEqualsWithDelta((float) $at['x'], (float) $later['x'], 0.001);
        self::assertEqualsWithDelta((float) $at['z'], (float) $later['z'], 0.001);
        self::assertEquals(0, $later['v']);
        $still = self::evaluate(self::arr($join['plan']), self::int($join['serverTimeMs']) + 20_000);
        self::assertEqualsWithDelta((float) $at['x'], $still->x, 0.001, 'A plan at rest under furled sails.');
        self::assertEqualsWithDelta((float) $at['z'], $still->z, 0.001);
    }

    public function testOnlinePlansAndTheOfflineEvaluationAreTheSameLegs(): void
    {
        $user = $this->user('Cheung Po Tsai');
        $epoch = $this->atSea($user, ...self::IONIAN);
        $set = $this->setVoyage($user, $epoch, [self::THREE_HOURS]);
        $t0 = self::int($set['serverTimeMs']);
        $plan = self::arr($set['plan']);
        self::assertSame($t0 + 60_000, $plan['endMs'], 'An online voyage plan covers two steps.');

        // Online: a poll every 10 s for 3 minutes. Each new plan starts where the last one is.
        for ($i = 0; $i < 18; ++$i) {
            $this->clock->sleep(10);
            $sync = $this->sync($user, $epoch);
            self::assertResponseIsSuccessful();
            $next = self::arr($sync['plan']);
            if ($next['rev'] !== $plan['rev']) {
                self::assertSame(0, (self::int($next['t0']) - $t0) % 30_000, 'Plans start on the voyage steps.');
                $there = self::evaluate($plan, self::int($next['t0']));
                $start = self::arr($next['start']);
                self::assertEqualsWithDelta($there->x, $start['x'], 1e-6);
                self::assertEqualsWithDelta($there->z, $start['z'], 1e-6);
                self::assertEqualsWithDelta($there->v, $start['v'], 1e-6);
                self::assertSame(self::int($plan['rev']) + 1, $next['rev']);
                $plan = $next;
            }
        }
        self::assertSame($t0 + 3 * self::MINUTE, $plan['t0']);
        $left = self::int($this->sync($user, $epoch)['serverTimeMs']);
        $this->leave($user, $epoch);
        $atLeave = self::evaluate($plan, $left);

        // The offline evaluation passes through the pose the captain last saw.
        $course = $this->course($user);
        $offline = $this->evaluator()->at($course, VoyageCheckpoint::start($course), $left);
        self::assertEqualsWithDelta($atLeave->x, $offline->pose->x, 1e-6);
        self::assertEqualsWithDelta($atLeave->z, $offline->pose->z, 1e-6);

        // And the plan on return is the offline evaluation's.
        $this->clock->sleep(20 * 60);
        $join = $this->join($user);
        $back = self::arr($join['plan']);
        $now = self::int($join['serverTimeMs']);
        $expected = $this->evaluator()->at($course, VoyageCheckpoint::start($course), $now);
        $seen = self::evaluate($back, $now);
        self::assertEqualsWithDelta($expected->pose->x, $seen->x, 1e-6);
        self::assertEqualsWithDelta($expected->pose->z, $seen->z, 1e-6);
    }

    public function testAShortVoyageShowsItsCoastAndTimeToRestAcrossARejoin(): void
    {
        $user = $this->user('Anne Dieu-le-Veut');
        $epoch = $this->atSea($user, ...self::IONIAN);
        $mark = ['x' => self::IONIAN[0] + 260, 'z' => self::IONIAN[1]];
        $set = $this->setVoyage($user, $epoch, [$mark]);
        $plan = Plan::fromArray(self::arr($set['plan']));
        self::assertSame(Plan::ARRIVED, $plan->end);
        self::assertSame('reefed', $plan->intent->sails);
        self::assertSame((int) ceil(($plan->endMs - $plan->t0) / 1000), self::arr($set['voyage'])['remainingSeconds']);
        $this->leave($user, $epoch);

        $this->clock->sleep(31);
        $back = $this->join($user);
        $resumed = Plan::fromArray(self::arr($back['plan']));
        self::assertSame('sailing', self::arr($back['voyage'])['status']);
        self::assertSame('furled', $resumed->legs[0]->drive);
        self::assertFalse($resumed->intent->rowing);
        self::assertSame($plan->endMs, $resumed->endMs);
        $now = self::int($back['serverTimeMs']);
        self::assertEqualsWithDelta($plan->evaluate($now)->v, $resumed->evaluate($now)->v, 1e-6);
        self::assertGreaterThan(0.5, $resumed->evaluate($now)->v);
        self::assertLessThan(0.051, $resumed->evaluate($plan->endMs - 1)->v);
        $rest = $resumed->evaluate($plan->endMs);
        self::assertSame(0.0, $rest->v);
        self::assertLessThanOrEqual(5, hypot($mark['x'] - $rest->x, $mark['z'] - $rest->z));
    }

    public function testAMultiLegRouteTurnsAtEachWaypointAndStopsAtTheLast(): void
    {
        $user = $this->user('Rachel Wall');
        $epoch = $this->atSea($user, ...self::IONIAN);
        $route = [['x' => 226300.0, 'z' => -64660.0], ['x' => 236300.0, 'z' => -64660.0], ['x' => 236300.0, 'z' => -76660.0]];
        $set = $this->setVoyage($user, $epoch, $route);
        self::assertResponseIsSuccessful();
        self::assertEquals($route, self::arr($set['voyage'])['waypoints']);
        $this->leave($user, $epoch);

        $this->clock->sleep(12 * 60);
        $join = $this->join($user);
        $voyage = self::arr($join['voyage']);
        self::assertSame('sailing', $voyage['status']);
        self::assertSame(1, $voyage['currentIndex'], 'Past the first waypoint (11.4 km), short of the second (21.4 km), after 12 min.');
        $this->leave($user, self::int($join['epoch']));

        $this->clock->sleep(60 * 60);
        $join = $this->join($user);
        $voyage = self::arr($join['voyage']);
        self::assertSame('arrived', $voyage['status']);
        self::assertSame(3, $voyage['currentIndex'], 'Every waypoint reached.');
        $at = self::arr(self::arr($join['plan'])['start']);
        self::assertLessThanOrEqual(40.0, hypot((float) $at['x'] - 236300.0, (float) $at['z'] + 76660.0));
        self::assertEquals(0, $at['v']);
    }

    public function testALegAcrossLandIsRefusedWithItsIndex(): void
    {
        // West of Calabria; the second leg would cross the toe of Italy into the Ionian.
        $user = $this->user('Hayreddin Barbarossa');
        $epoch = $this->atSea($user, ...self::TYRRHENIAN);
        $this->setVoyage($user, $epoch, [['x' => 39474.0, 'z' => 66792.0], ['x' => 175000.0, 'z' => 66792.0]]);
        self::assertResponseStatusCodeSame(422);
        self::assertSame('route_blocked', $this->errorCode());
        self::assertSame(1, self::arr($this->json()['error'])['leg']);

        $this->setVoyage($user, $epoch, [['x' => 131581.0, 'z' => 111320.0]], 'a-waypoint-on-land-0001');
        self::assertSame('route_blocked', $this->errorCode(), 'A waypoint on land.');
        self::assertSame(0, self::arr($this->json()['error'])['leg']);

        $sync = $this->sync($user, $epoch);
        self::assertArrayNotHasKey('voyage', $sync, 'A refused route stores nothing.');
    }

    public function testANewRouteMidVoyageStartsFromTheCurrentPose(): void
    {
        $user = $this->user('Grace Darling');
        $epoch = $this->atSea($user, ...self::IONIAN);
        $this->setVoyage($user, $epoch, [self::THREE_HOURS]);
        $first = $this->course($user);
        $this->leave($user, $epoch);

        $this->clock->sleep(10 * 60);
        $epoch = self::int($this->join($user)['epoch']);
        $this->clock->sleep(5);
        $set = $this->setVoyage($user, $epoch, [['x' => 260000.0, 'z' => -40000.0]], 'second-route-00000001');
        self::assertResponseIsSuccessful();
        $now = self::int($set['serverTimeMs']);
        $voyage = self::arr($set['voyage']);
        self::assertSame(2, $voyage['rev']);
        self::assertSame(0, $voyage['currentIndex']);
        $was = $this->evaluator()->at($first, VoyageCheckpoint::start($first), $now)->pose;
        $plan = self::arr($set['plan']);
        self::assertSame($now, $plan['t0']);
        self::assertEquals($was->rounded()->toArray(), $plan['start'], 'No jump: the new route starts where the ship is.');
        self::assertGreaterThan(3, $was->v, 'Under way (water speed; world speed is 4.3 times it).');
        self::assertSame($now, $this->course($user)->t0);
    }

    public function testFullChartCourseSurvivesAHeadwindAndTwoAbsences(): void
    {
        $user = $this->user('Adriatic Pilot');
        $epoch = $this->atSea($user, ...self::IONIAN);
        // Fallback wind blows from 315 degrees. The whole course is directly upwind.
        $route = [];
        for ($i = 1; $i <= 160; ++$i) {
            $route[] = ['x' => self::IONIAN[0] - $i * 100, 'z' => self::IONIAN[1] + $i * 100];
        }
        $order = $this->setVoyage($user, $epoch, $route);
        self::assertResponseIsSuccessful();
        self::assertTrue(self::arr(self::arr($order['plan'])['intent'])['rowing']);
        $this->leave($user, $epoch);
        $this->clock->sleep(740);
        $join = $this->join($user);
        $resumed = self::arr($join['voyage']);
        self::assertSame('sailing', $resumed['status']);
        self::assertEquals($route, $resumed['waypoints']);
        self::assertGreaterThanOrEqual(12, $resumed['currentIndex']);
        self::assertGreaterThan(3300, $resumed['distanceSailedM']);
        $this->leave($user, self::int($join['epoch']));
        $this->clock->sleep(5000);
        $arrival = self::arr($this->join($user)['voyage']);
        self::assertSame('arrived', $arrival['status']);
        self::assertSame(160, $arrival['currentIndex']);
    }

    public function testRoutesRejectTooManyOrInvalidWaypoints(): void
    {
        $user = $this->user('Jacquotte Delahaye');
        $epoch = $this->atSea($user, ...self::IONIAN);
        $tuning = $this->data()->tuning();
        $too = array_fill(0, $tuning->voyageMaxWaypoints + 1, ['x' => 226300.0, 'z' => -64660.0]);
        $this->setVoyage($user, $epoch, $too);
        self::assertResponseStatusCodeSame(422);
        self::assertSame('validation_failed', $this->errorCode());

        $bad = $this->setVoyage($user, $epoch, [['x' => 'east', 'z' => 0]], 'bad-waypoint-0000001');
        self::assertResponseStatusCodeSame(422);
        self::assertSame('validation_failed', self::arr($bad['error'])['code']);
    }

    public function testMultiDayVoyageCatchesUpInBatchesBeforeGivingBackTheHelm(): void
    {
        $user = $this->user('Adriatic Voyager');
        $epoch = $this->atSea($user, ...self::IONIAN);
        $long = [];
        // Westbound tacks shorten the return. Keep at least 49 hours of sailing.
        for ($i = 0; $i < 28; ++$i) {
            $long[] = 0 === $i % 2 ? ['x' => 319300.0, 'z' => -55660.0] : self::IONIAN_WAYPOINT;
        }
        $order = $this->setVoyage($user, $epoch, $long);
        self::assertResponseIsSuccessful();
        self::assertGreaterThan(49 * 3600, self::arr($order['voyage'])['remainingSeconds']);
        $this->leave($user, $epoch);
        $this->clock->sleep(49 * 3600);
        $budget = $this->data()->tuning()->voyageMaxStepsPerEval;
        for ($batch = 1; $batch <= 8; ++$batch) {
            self::assertSame(['catchingUp' => true], $this->join($user));
            self::assertResponseStatusCodeSame(202);
            self::assertSame($batch * $budget, $this->voyageRow($user)['checkpoint']?->step);
        }
        $join = $this->join($user);
        self::assertSame($epoch + 1, $join['epoch']);
        $voyage = self::arr($join['voyage']);
        self::assertSame('sailing', $voyage['status']);
        self::assertGreaterThan(1, $voyage['currentIndex']);
        self::assertEquals($long, $voyage['waypoints']);
        $sailed = $this->voyageRow($user)['checkpoint']?->sailedM;
        self::assertNotNull($sailed);
        self::assertEqualsWithDelta($sailed, $voyage['distanceSailedM'], 0.1);
        $this->leave($user, self::int($join['epoch']));
        $this->clock->sleep(3 * 24 * 3600);
        for ($i = 0; $i < 12; ++$i) {
            $back = $this->join($user);
            if (!isset($back['catchingUp'])) {
                break;
            }
        }
        $arrival = self::arr($back['voyage']);
        self::assertSame('arrived', $arrival['status']);
        self::assertSame(\count($long), $arrival['currentIndex']);
        self::assertGreaterThan(self::int($order['serverTimeMs']) + 49 * self::HOUR, $arrival['arrivedAtMs']);
        $total = $this->voyageRow($user)['checkpoint']?->sailedM;
        self::assertNotNull($total);
        self::assertGreaterThan(2800000, $total, 'The return boards cover more water than the straight route.');
        self::assertEqualsWithDelta($total - $sailed, $arrival['distanceSailedM'], 0.1);
    }

    public function testEveryStepSailsTheFallbackWindWithoutWeather(): void
    {
        $user = $this->user('Ching Shih');
        $epoch = $this->atSea($user, ...self::IONIAN);
        $set = $this->setVoyage($user, $epoch, [self::THREE_HOURS]);
        self::assertEquals(['rev' => 0, 'fromDeg' => 315, 'kn' => 12, 'sea' => 'breeze', 'source' => 'fallback', 'stale' => true], self::arr($set['plan'])['wind']);
        $course = $this->course($user);
        $evaluator = $this->evaluator();
        $cp = VoyageCheckpoint::start($course);
        for ($k = 0; $k < 5; ++$k) {
            $step = $evaluator->step($course, $cp);
            self::assertNotNull($step->wind);
            self::assertSame(0, $step->wind->rev);
            $cp = $step->next;
        }
    }

    public function testAStepNeverReadsWeatherPublishedAfterItsStart(): void
    {
        $wind = new MovementWind($this->data(), $this->regionalWeather(), MovementWind::REGIONAL);
        $evaluator = new VoyageEvaluator($this->data(), $wind);
        $published = (int) $this->clock->now()->format('Uv');
        $t0 = $published - 5 * self::MINUTE;
        // The mark starts dead upwind. The published south-westerly allows direct sail.
        $mark = ['x' => self::IONIAN[0] - 15000, 'z' => self::IONIAN[1] + 15000];
        $course = new VoyageCourse(1, 'sea:mediterranean', 1, $t0, new Pose(self::IONIAN[0], self::IONIAN[1], 0.0, 0.0), [$mark], 'full', 'hero-merchant', 0);

        $evaluator->horizon($published - 1);
        $before = $evaluator->at($course, VoyageCheckpoint::start($course), $published);
        /** @var WeatherRefresher $refresher */
        $refresher = static::getContainer()->get(WeatherRefresher::class);
        $refresher->refresh(true);

        $this->clock->sleep(30 * 60);
        $after = new VoyageEvaluator($this->data(), $wind);
        $after->horizon((int) $this->clock->now()->format('Uv'));
        $again = $after->at($course, VoyageCheckpoint::start($course), $published);
        self::assertSame($before->pose->toArray(), $again->pose->toArray(), 'A publication never rewrites a voyage already sailed.');

        // Step 10 starts at the publication and samples 30 s earlier; step 11 is the first to read it.
        $cp = $after->advance($course, VoyageCheckpoint::start($course), 10, 100);
        $step10 = $after->step($course, $cp);
        $step11 = $after->step($course, $step10->next);
        self::assertSame(0, $step10->wind?->rev);
        self::assertGreaterThan(0, $step11->wind?->rev);
        self::assertNotNull($step10->headingDeg);
        self::assertEqualsWithDelta(56.3, rad2deg(Sailing::trueWindAngle(deg2rad($step10->headingDeg), deg2rad(315))), 0.01);
        $p = $step11->from->pose;
        $bearing = Sailing::wrap(atan2($mark['x'] - $p->x, $mark['z'] - $p->z));
        self::assertEqualsWithDelta(rad2deg($bearing), $step11->headingDeg, 0.01);
        self::assertSame('full', $step11->legs[0]->drive);
    }

    public function testEvaluationIsDeterministicFromAnyCheckpoint(): void
    {
        $course = new VoyageCourse(7, 'sea:mediterranean', 3, self::T0, new Pose(self::IONIAN[0], self::IONIAN[1], 0.4, 0.0), [['x' => 226300.0, 'z' => -64660.0], self::THREE_HOURS], 'reefed', 'hero-merchant', 250);
        $start = VoyageCheckpoint::start($course);
        self::assertSame(0, $start->step);
        self::assertSame(self::T0, $start->t);
        self::assertEquals($course->start, $start->pose);

        $t = self::T0 + 47 * self::MINUTE + 12_345;
        $a = $this->evaluator()->at($course, $start, $t);
        $mid = $this->evaluator()->advance($course, $start, 50, 1000);
        self::assertSame(50, $mid->step);
        $restored = VoyageCheckpoint::fromArray(json_decode(json_encode($mid->toArray(), \JSON_THROW_ON_ERROR), true, 512, \JSON_THROW_ON_ERROR));
        $b = $this->evaluator()->at($course, $restored, $t);
        self::assertSame($a->pose->toArray(), $b->pose->toArray(), 'Bit-identical from the start and from a stored checkpoint.');
        self::assertSame($a->sailedM, $b->sailedM);
        self::assertSame($a->index, $b->index);
        self::assertEquals($this->evaluator()->plan($course, $mid, 2, 9, 0), $this->evaluator()->plan($course, $restored, 2, 9, 0));
    }

    public function testAnAwayShipStaysVisibleUntilSevenDaysAfterItArrives(): void
    {
        $owner = $this->user('Anne Dieu-le-Veut');
        $watcher = $this->user('Laurens de Graaf');
        $epoch = $this->atSea($owner, ...self::IONIAN);
        $set = $this->setVoyage($owner, $epoch, [['x' => 221300.0, 'z' => -57660.0]]);
        self::assertResponseIsSuccessful();
        $this->leave($owner, $epoch);
        $this->seed($watcher, 222000.0, -57000.0, self::T0);

        $this->clock->sleep(30 * 60);
        $watch = self::int($this->join($watcher)['epoch']);
        $entry = $this->rosterEntry($this->sync($watcher, $watch), $owner);
        self::assertNotNull($entry, 'Arrived and away, still at sea.');
        self::assertArrayNotHasKey('offlineVoyage', $entry);
        self::assertTrue($entry['away']);
        self::assertSame('arrived', self::arr($entry['plan'])['end']);

        $arrived = $this->arrivedAt($owner);
        self::assertSame($arrived + 7 * 24 * self::HOUR, $this->voyageRow($owner)['visible_until_ms']);
        self::assertLessThan(self::int($set['serverTimeMs']) + 10 * self::MINUTE, $arrived);
        $this->clock->sleep(($arrived + 7 * 24 * self::HOUR - self::MINUTE - (int) $this->clock->now()->format('Uv')) / 1000);
        $watch = self::int($this->join($watcher)['epoch']);
        self::assertNotNull($this->rosterEntry($this->sync($watcher, $watch), $owner), 'A minute before the seven days end.');

        $this->clock->sleep(2 * 60);
        $watch = self::int($this->join($watcher)['epoch']);
        self::assertNull($this->rosterEntry($this->sync($watcher, $watch), $owner), 'Gone seven days after arrival.');

        // The captain's return makes the ship live again, wherever the voyage left it.
        $back = $this->join($owner);
        self::assertSame('arrived', self::arr($back['voyage'])['status']);
        $entry = $this->rosterEntry($this->sync($watcher, $watch), $owner);
        self::assertNotNull($entry);
        self::assertArrayNotHasKey('away', $entry, 'A live captain carries no away key.');
    }

    public function testAScheduledRaiderBlocksDepartureAndRecordsTheChallenge(): void
    {
        $owner = $this->user('Adriatic Lookout');
        $epoch = $this->atSea($owner, 110122, -209138);
        $this->sync($owner, $epoch);
        self::assertSame(self::T0, $this->voyageRow($owner)['last_challenge_ms'] ?? null);
        $this->setVoyage($owner, $epoch, [['x' => 110322, 'z' => -209138]]);
        self::assertResponseStatusCodeSame(409);
        self::assertSame('offline_encounter', $this->errorCode());
        self::assertSame(VoyageStore::IDLE, $this->voyageRow($owner)['status']);
    }

    public function testShelteredDepartureIgnoresPassingRaider(): void
    {
        $owner = $this->user('Adriatic Lookout');
        // Route 229, station five. The armed crew in slot 22 circles 160 m from here.
        $epoch = $this->atSea($owner, -237640, 831415);
        $sync = $this->sync($owner, $epoch);
        self::assertNull($sync['toll'] ?? null);
        self::assertNull($this->voyageRow($owner)['last_challenge_ms'] ?? null);
        $this->setVoyage($owner, $epoch, [['x' => -237440, 'z' => 831415]]);
        self::assertResponseIsSuccessful();
        $this->leave($owner, $epoch);
        self::assertResponseIsSuccessful();
        self::assertNull($this->voyageRow($owner)['last_challenge_ms'] ?? null);
    }

    public function testAnUnsafeDisconnectStopsAtTheLeaseAndCannotEscapeOnRejoin(): void
    {
        $owner = $this->user('Grace O Malley');
        $epoch = $this->atSea($owner, ...self::IONIAN);
        $order = $this->setVoyage($owner, $epoch, [self::THREE_HOURS]);
        $lease = self::int($order['leaseUntilMs']);
        $this->db()->update('movement_voyage', ['last_challenge_ms' => self::T0], ['actor_id' => $this->actorId($owner)]);
        $sync = $this->sync($owner, $epoch);
        self::assertSame('offline_cooldown', self::arr($sync['voyage'])['offlineRefusal']);
        $this->postJson('/api/v1/movement/leave', ['epoch' => $epoch]);
        self::assertSame('offline_cooldown', $this->errorCode());
        $course = $this->course($owner);
        $atLease = $this->evaluator()->at($course, VoyageCheckpoint::start($course), $lease);
        $this->clock->sleep(300);
        $back = $this->join($owner);
        self::assertSame('stopped', self::arr($back['voyage'])['status']);
        self::assertSame($lease, self::arr($back['voyage'])['arrivedAtMs']);
        self::assertEqualsWithDelta($atLease->pose->x, self::arr(self::arr($back['plan'])['start'])['x'], 0.001);
    }

    public function testAnAdministratorChangesTheHoldOfAShipThatHasSailedAloneForDays(): void
    {
        $user = $this->user('Anne Bonny');
        $epoch = $this->atSea($user, ...self::IONIAN);
        $long = [];
        for ($i = 0; $i < 28; ++$i) {
            $long[] = 0 === $i % 2 ? ['x' => 319300.0, 'z' => -55660.0] : self::IONIAN_WAYPOINT;
        }
        $this->setVoyage($user, $epoch, $long);
        self::assertResponseIsSuccessful();
        $this->leave($user, $epoch);
        $course = $this->course($user);
        $left = (int) $this->clock->now()->format('Uv');
        $this->clock->sleep(20 * 3600);
        $now = (int) $this->clock->now()->format('Uv');
        $evaluator = $this->evaluator();
        $sailed = $evaluator->at($course, VoyageCheckpoint::start($course), $left)->sailedM;
        $there = $evaluator->at($course, VoyageCheckpoint::start($course), $now, 5000);
        self::assertTrue($there->complete);

        $this->saveHold($user, 'grain', 1200);
        self::assertSelectorExists('.notice.success');
        $voyage = $this->voyageRow($user);
        self::assertSame(VoyageStore::SAILING, $voyage['status']);
        self::assertSame(500, $voyage['load_permille']);
        self::assertSame($now, $voyage['t0_ms']);
        self::assertSame($there->pose->rounded()->toArray(), $voyage['start_pose']?->rounded()->toArray(), 'She carries on from where she was.');
        self::assertCount(\count($long) - $there->index, $voyage['waypoints']);

        $back = self::arr($this->join($user)['voyage']);
        self::assertSame('sailing', $back['status']);
        self::assertEqualsWithDelta($there->sailedM - $sailed, $back['distanceSailedM'], 1.0, 'The captain reads the whole distance sailed alone.');
    }

    public function testCatchingUpGoesOnFromWhereTheLastTryEnded(): void
    {
        $user = $this->user('Jeanne de Clisson');
        $epoch = $this->atSea($user, ...self::IONIAN);
        $this->setVoyage($user, $epoch, array_merge(...array_fill(0, 14, [['x' => 319300.0, 'z' => -55660.0], self::IONIAN_WAYPOINT])));
        $this->leave($user, $epoch);
        $this->clock->sleep(20 * 3600);
        $captain = (int) $this->db()->fetchOne('SELECT id FROM captain WHERE user_id = ?', [$user->getId()]);
        $pilot = static::getContainer()->get(MovementService::class);
        // Twenty hours are 2,400 steps. No time to spare still gives one round of 720, and changeLoad() adds its own.
        foreach ([false, false, true] as $there) {
            $pilot->catchUp($captain, 0);
            try {
                $pilot->changeLoad($captain, 500, 0, (int) $this->clock->now()->format('Uv'));
                self::assertTrue($there);
            } catch (MovementException $e) {
                self::assertSame('voyage_behind', $e->errorCode);
                self::assertFalse($there);
            }
        }
        self::assertSame(500, $this->voyageRow($user)['load_permille']);
    }

    public function testAnAdministratorsHoldEditDoesNotFreeAShipStoppedAtTheLease(): void
    {
        $owner = $this->user('Mary Read');
        $epoch = $this->atSea($owner, ...self::IONIAN);
        $order = $this->setVoyage($owner, $epoch, [self::THREE_HOURS]);
        $lease = self::int($order['leaseUntilMs']);
        $this->db()->update('movement_voyage', ['last_challenge_ms' => self::T0], ['actor_id' => $this->actorId($owner)]);
        $this->sync($owner, $epoch);
        $this->postJson('/api/v1/movement/leave', ['epoch' => $epoch]);
        self::assertSame('offline_cooldown', $this->errorCode());
        $course = $this->course($owner);
        $atLease = $this->evaluator()->at($course, VoyageCheckpoint::start($course), $lease);
        $this->clock->sleep(1800);

        $this->saveHold($owner, 'grain', 1200);
        self::assertSelectorExists('.notice.success');
        self::assertSame(500, (int) $this->db()->fetchOne('SELECT load_permille FROM movement_actor WHERE id = ?', [$this->actorId($owner)]));

        $back = $this->join($owner);
        self::assertSame('stopped', self::arr($back['voyage'])['status']);
        self::assertSame($lease, self::arr($back['voyage'])['arrivedAtMs']);
        self::assertEqualsWithDelta($atLease->pose->x, self::arr(self::arr($back['plan'])['start'])['x'], 0.001);
    }

    public function testANewLoadUnderALiveLeaseChecksTheDepartureAgain(): void
    {
        $owner = $this->user('Sayyida al Hurra');
        $epoch = $this->atSea($owner, ...self::IONIAN);
        $this->setVoyage($owner, $epoch, [self::THREE_HOURS]);
        self::assertNull($this->voyageRow($owner)['offline_refusal'] ?? null);
        $this->db()->update('movement_voyage', ['last_challenge_ms' => self::T0], ['actor_id' => $this->actorId($owner)]);
        $this->saveHold($owner, 'grain', 1200);
        self::assertSelectorExists('.notice.success');
        self::assertSame(500, $this->voyageRow($owner)['load_permille']);
        self::assertSame('offline_cooldown', $this->voyageRow($owner)['offline_refusal'] ?? null);
    }

    public function testOfflineVoyageRefusesHailWithoutChangingEitherShipUntilRejoin(): void
    {
        $owner = $this->user('Anne Bonny');
        $watcher = $this->user('Mary Read');
        $epoch = $this->atSea($owner, ...self::IONIAN);
        $watch = $this->atSea($watcher, self::IONIAN[0] + 100, self::IONIAN[1]);
        $this->setVoyage($owner, $epoch, [self::THREE_HOURS]);
        $this->leave($owner, $epoch);
        $target = $this->actorId($owner);
        $snapshot = fn () => $this->db()->fetchAllAssociative('SELECT a.*, v.* FROM movement_actor a JOIN movement_voyage v ON v.actor_id = a.id ORDER BY a.id');
        $before = $snapshot();
        $this->client->loginUser($watcher);
        $this->postJson('/api/v1/movement/hail/'.$target, ['epoch' => $watch]);
        self::assertResponseStatusCodeSame(409);
        self::assertSame($before, $snapshot());
        $this->sync($owner, self::int($this->join($owner)['epoch']));
        $this->client->loginUser($watcher);
        $this->postJson('/api/v1/movement/hail/'.$target, ['epoch' => $watch]);
        self::assertResponseIsSuccessful();
    }

    public function testAwaySelectionFiltersBeforeTheLimitAndReadsBoxesFromTheIndex(): void
    {
        $owner = $this->user('Away fleet');
        $this->atSea($owner, ...self::IONIAN);
        $actor = $this->actorId($owner);
        $db = $this->db();
        $db->executeStatement("INSERT INTO user_account (email,display_name,password,roles,created_at)
            SELECT CONCAT('away',seq,'@example.test'), CONCAT('Away ',seq), 'unused','[]',NOW() FROM seq_1_to_3000");
        $db->executeStatement("INSERT INTO movement_actor
            (user_id,scene_id,hull_id,load_permille,epoch,revision,intent_seq,intent,plan,plan_end_ms,lease_until_ms,lease_renewed_ms,updated_at_ms)
            SELECT u.id,'test:away',hull_id,0,epoch,seq,0,intent,plan,plan_end_ms,? + (seq % 7 = 0),0,0
            FROM movement_actor a JOIN seq_1_to_3000 JOIN user_account u ON u.email=CONCAT('away',seq,'@example.test') WHERE a.id=?", [self::T0, $actor]);
        $db->executeStatement("INSERT INTO movement_voyage
            (actor_id,scene_id,rev,status,waypoints,sails,hull_id,load_permille,t0_ms,plan_epoch,rev_base,rev_step,away_sailed_m,visible_until_ms,min_x,max_x,min_z,max_z,updated_at_ms)
            SELECT id,scene_id,revision,'idle','[]','furled',hull_id,0,0,epoch,1,0,0,0,0,0,0,0,0
            FROM movement_actor WHERE scene_id='test:away'");
        $except = (int) $db->fetchOne("SELECT id FROM movement_actor WHERE scene_id='test:away' AND revision=1");
        $store = static::getContainer()->get(VoyageStore::class);
        $holder = $this->debugData();
        foreach ([[50, 9], [3000, 9], [3000, 3000]] as [$visible, $near]) {
            $db->executeStatement("UPDATE movement_voyage SET visible_until_ms=? + IF(rev<=?, CEIL(rev/8), 0),
                min_x=IF(rev<=?, rev%3, 5001), max_x=6000, min_z=-5000, max_z=5000 WHERE scene_id='test:away'", [self::T0, $visible, $near]);
            $expected = $db->fetchAllAssociative("SELECT v.actor_id, v.rev, u.display_name
                FROM movement_voyage v JOIN movement_actor a ON a.id=v.actor_id JOIN user_account u ON u.id=a.user_id
                WHERE v.scene_id='test:away' AND v.visible_until_ms>? AND v.min_x<=5000 AND v.max_x>=-5000 AND v.min_z<=5000 AND v.max_z>=-5000
                AND a.scene_id=v.scene_id AND a.lease_until_ms<=? AND a.guest_key IS NULL AND v.actor_id<>?
                ORDER BY v.visible_until_ms DESC, v.min_x DESC, v.max_x DESC, v.min_z DESC, v.max_z DESC, v.actor_id DESC LIMIT 40", [self::T0, self::T0, $except]);
            $holder->reset();
            $ships = $store->awayInScene('test:away', self::T0, 0, 0, 5000, 40, $except);
            self::assertCount(9 === $near ? 7 : 40, $ships);
            self::assertSame(array_column($expected, 'actor_id'), array_column(array_column($ships, 'voyage'), 'actor_id'));
            self::assertSame(array_column($expected, 'rev'), array_column(array_column($ships, 'voyage'), 'rev'));
            self::assertSame(array_column($expected, 'display_name'), array_column($ships, 'name'));
            $query = array_values($holder->getData())[0][0];
            $plan = $db->fetchAllAssociative('EXPLAIN '.$query['sql'], array_values($query['params']));
            self::assertSame('idx_voyage_scene_visible', $plan[0]['key']);
            self::assertStringContainsString('Using index', $plan[0]['Extra']);
            self::assertStringNotContainsString('filesort', $plan[0]['Extra']);
        }
    }

    public function testObserversSeeASailingAwayShipWithoutLockingItsRows(): void
    {
        $owner = $this->user('Calico Jack');
        $watcher = $this->user('Charles Vane');
        $epoch = $this->atSea($owner, ...self::IONIAN);
        $this->setVoyage($owner, $epoch, [self::THREE_HOURS]);
        $this->leave($owner, $epoch);
        $course = $this->course($owner);

        // The watcher sails in company, 1.5 km off the route after 20 minutes.
        $this->clock->sleep(20 * 60);
        $now = (int) $this->clock->now()->format('Uv');
        $there = $this->evaluator()->at($course, VoyageCheckpoint::start($course), $now)->pose;
        $this->seed($watcher, $there->x + 1500, $there->z, self::T0);
        $watch = self::int($this->join($watcher)['epoch']);

        $sync = $this->sync($watcher, $watch);
        // The kernel of the request just made, with the queries it ran.
        $holder = $this->debugData();
        $now = self::int($sync['serverTimeMs']);
        $entry = $this->rosterEntry($sync, $owner);
        self::assertNotNull($entry);
        self::assertTrue($entry['away']);
        self::assertTrue($entry['offlineVoyage']);
        $plan = self::arr($entry['plan']);
        self::assertArrayNotHasKey('intent', $plan);
        $expected = $this->evaluator()->at($course, VoyageCheckpoint::start($course), $now)->pose;
        $seen = self::evaluate($plan, $now);
        self::assertEqualsWithDelta($expected->x, $seen->x, 1e-6, 'Observers evaluate the voyage the owner would find.');
        self::assertEqualsWithDelta($expected->z, $seen->z, 1e-6);
        self::assertGreaterThan(3, $seen->v);

        $locks = [];
        foreach ($holder->getData() as $queries) {
            foreach ($queries as $q) {
                if (str_contains(strtoupper((string) $q['sql']), 'FOR UPDATE')) {
                    $locks[] = [(string) $q['sql'], array_values((array) $q['params'])];
                }
            }
        }
        self::assertNotSame([], $locks, 'The watcher locks its own rows.');
        // movement_actor is locked by the watcher's captain, movement_voyage by the actor id.
        $own = [[(int) $this->db()->fetchOne('SELECT captain_id FROM movement_actor WHERE user_id = ?', [$watcher->getId()])], [$this->actorId($watcher)]];
        foreach ($locks as [$sql, $params]) {
            self::assertContains($params, $own, 'Only the watcher\'s rows are locked: '.$sql);
        }
    }

    public function testACommandIdReplaysTheSameVoyageAndRefusesAnother(): void
    {
        $user = $this->user('Bartholomew Roberts');
        $epoch = $this->atSea($user, ...self::IONIAN);
        $first = $this->setVoyage($user, $epoch, [self::THREE_HOURS], 'same-command-0000001');
        self::assertResponseIsSuccessful();

        $this->clock->sleep(2);
        $again = $this->setVoyage($user, $epoch, [self::THREE_HOURS], 'same-command-0000001');
        self::assertResponseIsSuccessful();
        self::assertSame($first, $again, 'A retry replays the stored answer.');
        self::assertSame(1, $this->course($user)->rev);

        $this->setVoyage($user, $epoch, [['x' => 226300.0, 'z' => -64660.0]], 'same-command-0000001');
        self::assertResponseStatusCodeSame(409);
        self::assertSame('idempotency_conflict', $this->errorCode());

        $this->postVoyage($user, ['epoch' => $epoch, 'commandId' => 'cancel-command-00001', 'cancel' => true]);
        self::assertResponseIsSuccessful();
        $cancel = $this->json();
        self::assertSame('cancelled', self::arr($cancel['voyage'])['status']);
        self::assertSame('furled', self::arr(self::arr($cancel['plan'])['intent'])['sails'], 'The ship holds where it is.');
        $this->postVoyage($user, ['epoch' => $epoch, 'commandId' => 'cancel-command-00001', 'cancel' => true]);
        self::assertSame($cancel, $this->json());
        self::assertArrayNotHasKey('voyage', $this->sync($user, $epoch), 'A cancelled voyage is not reported.');
    }

    public function testAHelmOrderCancelsTheVoyage(): void
    {
        $user = $this->user('Samuel Bellamy');
        $epoch = $this->atSea($user, ...self::IONIAN);
        $this->setVoyage($user, $epoch, [self::THREE_HOURS]);
        $this->clock->sleep(40);
        $this->client->loginUser($user);
        $this->postJson('/api/v1/movement/intent', ['epoch' => $epoch, 'seq' => 1, 'headingDeg' => 270, 'sails' => 'reefed', 'rowing' => false]);
        self::assertSame('accepted', $this->json()['outcome']);
        self::assertEquals(270, self::arr(self::arr($this->json()['plan'])['intent'])['headingDeg']);
        self::assertArrayNotHasKey('voyage', $this->sync($user, $epoch));
        $this->leave($user, $epoch);
        self::assertSame('cancelled', $this->voyageRow($user)['status']);
    }

    public function testGuestsGetNoVoyage(): void
    {
        $this->client->getCookieJar()->clear();
        $this->postJson('/api/v1/auth/guest', []);
        self::assertResponseStatusCodeSame(201);
        $this->postJson('/api/v1/movement/join', ['sceneId' => 'sea:mediterranean', 'hullId' => 'hero-merchant']);
        self::assertResponseIsSuccessful();
        $join = $this->json();
        $epoch = self::int($join['epoch']);
        $actorId = self::int(self::arr($join['plan'])['actorId']);

        $this->postJson('/api/v1/movement/voyage', ['epoch' => $epoch, 'commandId' => 'guest-command-000001', 'waypoints' => [self::THREE_HOURS], 'sails' => 'full']);
        self::assertResponseStatusCodeSame(403);
        self::assertSame('registered_only', $this->errorCode());
        $this->postJson('/api/v1/movement/voyage', ['epoch' => $epoch, 'commandId' => 'guest-command-000002', 'cancel' => true]);
        self::assertSame('registered_only', $this->errorCode());

        $this->postJson('/api/v1/movement/leave', ['epoch' => $epoch]);
        self::assertResponseIsSuccessful();
        self::assertSame(0, (int) $this->db()->fetchOne('SELECT COUNT(*) FROM movement_voyage'), 'No voyage row: a guest\'s ship is never kept at sea.');
        self::assertSame(0, (int) $this->db()->fetchOne('SELECT COUNT(*) FROM movement_actor WHERE id = ?', [$actorId]), 'Leaving ends the guest ship.');
    }

    public function testOfflineArrivalRecordsTheQuayAtArrival(): void
    {
        // This passage takes 1,978.471 s in the fixture wind.
        $this->clock->sleep(5521.529);
        $user = $this->user('Book sailor');
        $port = 'gn-2523620';
        $town = static::getContainer()->get(\App\World\WorldMap::class)->settlement($port);
        self::assertNotNull($town);
        $q = $town['harbour'];
        $epoch = $this->atSea($user, $q['x'] + 10000, $q['z'] - 10000);
        $this->setVoyage($user, $epoch, [$q]);
        self::assertResponseIsSuccessful();
        $this->leave($user, $epoch);
        $this->clock->sleep(3600);
        // An edit after arrival must not appear in the delayed observation.
        $market = static::getContainer()->get(\App\Market\PortMarket::class);
        $items = $market->listings($port, $town['rank']);
        $good = array_key_first($items);
        self::assertNotNull($good);
        $market->adjust($this->user('Stock keeper', true), $town, $good, 0, $items[$good]['stock'], 100, 100, 99999, 1, false);
        $this->clock->sleep(3 * 3600);
        $arrival = self::arr($this->join($user)['voyage']);
        self::assertSame('arrived', $arrival['status']);
        $this->client->request('GET', '/api/v1/market-book?port='.$port);
        self::assertLessThan(90000, $this->json()['entries'][$port]['goods'][$good]['buy']);
        self::assertSame($arrival['arrivedAtMs'], $this->json()['entries'][$port]['observedAt']);
        self::assertSame(self::T0 + 7500000, $arrival['arrivedAtMs']);
    }

    // ---------------------------------------------------------------- helpers

    /** A captain joined at rest at (x, z) in open water; returns the epoch. */
    private function atSea(User $user, float $x, float $z): int
    {
        $this->seed($user, $x, $z, self::T0);

        return self::int($this->join($user)['epoch']);
    }

    /**
     * @param list<array<string, mixed>> $waypoints
     *
     * @return array<string, mixed>
     */
    private function setVoyage(User $user, int $epoch, array $waypoints, string $commandId = 'voyage-command-00001'): array
    {
        $this->postVoyage($user, ['epoch' => $epoch, 'commandId' => $commandId, 'waypoints' => $waypoints, 'sails' => 'full']);

        return $this->json();
    }

    /** An administrator sets the units of one good in this captain's hold. */
    private function saveHold(User $user, string $good, int $units): void
    {
        $this->client->loginUser($this->user('Harbour Master', admin: true));
        $captain = (int) $this->db()->fetchOne('SELECT id FROM captain WHERE user_id = ?', [$user->getId()]);
        $page = $this->client->request('GET', '/admin/users/'.$user->getId().'/captains/'.$captain);
        $this->client->submit($page->selectButton('Save silver and hold')->form(["hold[$good]" => (string) $units]));
        $this->client->followRedirect();
    }

    /** @param array<string, mixed> $body */
    private function postVoyage(User $user, array $body): void
    {
        $this->client->loginUser($user);
        $this->postJson('/api/v1/movement/voyage', $body);
    }

    /** @return array<string, mixed> */
    private function join(User $user): array
    {
        $this->client->loginUser($user);
        $this->postJson('/api/v1/movement/join', ['sceneId' => 'sea:mediterranean', 'hullId' => 'hero-merchant']);
        self::assertResponseIsSuccessful();

        return $this->json();
    }

    /** @return array<string, mixed> */
    private function sync(User $user, int $epoch): array
    {
        $this->client->loginUser($user);
        $this->postJson('/api/v1/movement/sync', ['epoch' => $epoch]);
        self::assertResponseIsSuccessful();

        return $this->json();
    }

    private function leave(User $user, int $epoch): void
    {
        $this->client->loginUser($user);
        $this->postJson('/api/v1/movement/leave', ['epoch' => $epoch]);
        self::assertResponseIsSuccessful();
    }

    /** Stores a captain at rest at (x, z) with a dead lease, as if it had sailed there and left. */
    private function seed(User $user, float $x, float $z, int $leaseUntilMs): void
    {
        $userId = (int) $user->getId();
        $intent = Intent::hold(0);
        /** @var MovementStore $store */
        $store = static::getContainer()->get(MovementStore::class);
        /** @var CaptainRoster $roster */
        $roster = static::getContainer()->get(CaptainRoster::class);
        $store->withLockedRow(Actor::captain($userId, $roster->ensureActive($userId)), static function (?array $row, int $id) use ($store, $userId, $x, $z, $leaseUntilMs, $intent): void {
            $plan = new Plan($id, 'sea:mediterranean', 1, 1, self::T0, new Pose($x, $z, 0, 0), [], self::T0, 'open', ['rev' => 0, 'fromDeg' => 315, 'kn' => 12, 'sea' => 'breeze'], $intent);
            $store->save([
                'id' => $id, 'user_id' => $userId, 'guest_key' => null, 'guest_label' => null, 'removed_at_ms' => null,
                'scene_id' => 'sea:mediterranean', 'hull_id' => 'hero-merchant', 'join_id' => '', 'load_permille' => 0, 'epoch' => 1, 'revision' => 1,
                'intent_seq' => 0, 'intent' => $intent, 'plan' => $plan, 'anchored' => false, 'cast_ms' => null, 'fish_ready_ms' => null, 'plan_end_ms' => self::T0, 'lease_until_ms' => $leaseUntilMs,
                'lease_renewed_ms' => self::T0, 'updated_at_ms' => self::T0,
            ]);
        }, create: true);
    }

    private function actorId(User $user): int
    {
        return (int) $this->db()->fetchOne('SELECT id FROM movement_actor WHERE user_id = ?', [$user->getId()]);
    }

    /**
     * @param array<string, mixed> $sync
     *
     * @return array<array-key, mixed>|null
     */
    private function rosterEntry(array $sync, User $of): ?array
    {
        foreach (self::arr($sync['roster']) as $entry) {
            $entry = self::arr($entry);
            if ($entry['actorId'] === $this->actorId($of)) {
                return $entry;
            }
        }

        return null;
    }

    private function course(User $user): VoyageCourse
    {
        $course = VoyageStore::course($this->voyageRow($user));
        self::assertNotNull($course);

        return $course;
    }

    private function arrivedAt(User $user): int
    {
        $row = $this->voyageRow($user);
        $course = VoyageStore::course($row);
        self::assertNotNull($course);
        self::assertNotNull($row['checkpoint']);
        $state = $this->evaluator()->at($course, $row['checkpoint'], (int) $this->clock->now()->format('Uv'));
        self::assertSame('arrived', $state->status);
        self::assertNotNull($state->endedAtMs);

        return $state->endedAtMs;
    }

    /** @return VoyageRow */
    private function voyageRow(User $user): array
    {
        $row = $this->voyageRowOrNull($user);
        self::assertNotNull($row);

        return $row;
    }

    /** @return VoyageRow|null */
    private function voyageRowOrNull(User $user): ?array
    {
        /** @var VoyageStore $store */
        $store = static::getContainer()->get(VoyageStore::class);

        return $store->lock($this->actorId($user));
    }

    /** A fresh evaluator: no memo shared with the requests under test. */
    private function evaluator(): VoyageEvaluator
    {
        /** @var MovementWind $wind */
        $wind = static::getContainer()->get(MovementWind::class);
        $evaluator = new VoyageEvaluator($this->data(), $wind);
        $evaluator->horizon((int) $this->clock->now()->format('Uv'));

        return $evaluator;
    }

    private function data(): MovementData
    {
        /** @var MovementData $data */
        $data = static::getContainer()->get(MovementData::class);

        return $data;
    }

    private function regionalWeather(): RegionalWeather
    {
        /** @var RegionalWeather $weather */
        $weather = static::getContainer()->get(RegionalWeather::class);

        return $weather;
    }

    private function debugData(): DebugDataHolder
    {
        // Registered by DoctrineBundle when the kernel is in debug mode, as the test kernel is.
        /** @var DebugDataHolder $holder */
        $holder = static::getContainer()->get('doctrine.debug_data_holder');

        return $holder;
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
