<?php

declare(strict_types=1);

namespace App\Tests\Unit\Movement;

use App\Movement\MovementWind;
use App\Movement\Pose;
use App\Movement\Sailing;
use App\Movement\StraightRouteLegs;
use App\Movement\Trajectory;
use App\Movement\VoyageCheckpoint;
use App\Movement\VoyageCourse;
use App\Movement\VoyageEvaluator;
use App\Movement\VoyagePilot;
use App\Movement\Wind;
use App\Weather\RegionalWeather;
use App\Weather\WeatherRegions;
use App\Weather\WeatherStore;
use Doctrine\DBAL\Connection;
use PHPUnit\Framework\TestCase;

final class VoyagePilotTest extends TestCase
{
    public function testThePilotChoosesTheFasterMeansOfMakingProgressAndHonoursRestrictedWater(): void
    {
        $data = MovementFixtures::data();
        $hull = $data->hull('hero-merchant') ?? throw new \LogicException();
        $pilot = new VoyagePilot($data);
        $p = new Pose(219300, -55660, 0, 0);
        $route = [['x' => $p->x, 'z' => $p->z + 5000]];
        $course = new VoyageCourse(1, $data->seaSceneId(), 1, MovementFixtures::T0, $p, $route, 'full', $hull->id, 1000);
        $light = new Wind(1, 0, 4, 'breeze', 60000);
        $fresh = new Wind(1, 0, 14, 'breeze', 60000);
        $beam = new Wind(1, 90, 14, 'breeze', 60000);
        $oars = $pilot->order($course, 0, $p, $hull, $light, false);
        self::assertTrue($oars->rowing);
        self::assertSame('furled', $oars->sails);
        self::assertSame(0.0, $oars->headingDeg);
        $tack = $pilot->order($course, 0, $p, $hull, $fresh, false);
        self::assertFalse($tack->rowing);
        self::assertSame('full', $tack->sails);
        self::assertEqualsWithDelta(56.3, $tack->headingDeg, 0.1);
        self::assertSame(0.0, $pilot->order($course, 0, $p, $hull, $beam, false)->headingDeg);
        self::assertTrue($pilot->order($course, 0, $p, $hull, $beam, true)->rowing);
        $short = new VoyageCourse(1, $data->seaSceneId(), 1, MovementFixtures::T0, $p, [['x' => $p->x, 'z' => $p->z + 140]], 'full', $hull->id, 1000);
        self::assertTrue($pilot->order($short, 0, $p, $hull, $fresh, false)->rowing);
    }

    public function testThePilotChecksEachBoardInTheSeteRoadstead(): void
    {
        $data = MovementFixtures::data();
        $hull = $data->hull('hero-merchant') ?? throw new \LogicException();
        $pilot = new VoyagePilot($data);
        // The bank is about 248 m away. A southerly allows a tack away from shore.
        $roadstead = new Pose(-991532, 600334, M_PI, 0);
        $coastal = new VoyageCourse(1, $data->seaSceneId(), 1, MovementFixtures::T0, $roadstead, [['x' => $roadstead->x, 'z' => $roadstead->z - 5000]], 'full', $hull->id, 1000);
        self::assertFalse($pilot->order($coastal, 0, $roadstead, $hull, new Wind(1, 180, 14, 'breeze', 60000), false)->rowing);

        // The preferred turn to 296.3 degrees would hit the bank. The southern board is clear.
        $p = new Pose(-991532, 600334, deg2rad(240), 1.2);
        $route = (new StraightRouteLegs($data))->route($p, [['x' => $p->x + 5000 * sin($p->h), 'z' => $p->z + 5000 * cos($p->h)]], $hull);
        $west = new VoyageCourse(1, $data->seaSceneId(), 1, MovementFixtures::T0, $p, $route, 'full', $hull->id, 0);
        $wind = new Wind(1, 240, 14, 'breeze', 60000);
        $order = $pilot->order($west, 0, $p, $hull, $wind, false);
        self::assertFalse($order->rowing);
        self::assertEqualsWithDelta(183.7, $order->headingDeg, 0.1);

        // A bank blocks the return from a detour to the east. Take the faster direct option.
        $p = new Pose(-991532, 600334, deg2rad(95), 1.2);
        $route = (new StraightRouteLegs($data))->route($p, [['x' => $p->x + 5000 * sin($p->h), 'z' => $p->z + 5000 * cos($p->h)]], $hull);
        $east = new VoyageCourse(1, $data->seaSceneId(), 1, MovementFixtures::T0, $p, $route, 'full', $hull->id, 0);
        self::assertTrue($pilot->order($east, 0, $p, $hull, new Wind(1, 95, 12.4, 'breeze', 60000), false)->rowing);
        $reach = $pilot->order($east, 0, $p, $hull, new Wind(1, 140, 12.4, 'breeze', 60000), false);
        self::assertSame('full', $reach->sails);
        self::assertSame(95.0, $reach->headingDeg);
    }

    public function testWindAndBearingChangesRerankAllThreeChoicesOnTheSameVoyage(): void
    {
        $data = MovementFixtures::data();
        $hull = $data->hull('hero-merchant') ?? throw new \LogicException();
        $pilot = new VoyagePilot($data);
        $p = new Pose(219300, -55660, deg2rad(50), 1.2);
        $end = ['x' => $p->x + 5000 * sin($p->h), 'z' => $p->z + 5000 * cos($p->h)];
        $course = new VoyageCourse(1, $data->seaSceneId(), 1, MovementFixtures::T0, $p, [$end], 'full', $hull->id, 0);
        $order = static fn (float $from, float $kn) => $pilot->order($course, 0, $p, $hull, new Wind(1, $from, $kn, 'breeze', 60000), false);
        self::assertTrue($order(27, 2)->rowing);
        self::assertSame(83.3, $order(27, 12.4)->headingDeg);
        // At 45 degrees direct sail beats oars, but a pair of tacks still beats both.
        self::assertSame(61.3, $order(5, 12.4)->headingDeg);
        self::assertSame(50.0, $order(357, 12.4)->headingDeg);
        self::assertSame('full', $order(140, 12.4)->sails);
        self::assertSame('reefed', $order(140, 40)->sails);
        self::assertSame(16.7, $order(73, 12.4)->headingDeg);
    }

    public function testThePilotReefsAndCoastsToRestUsingTheLoadedHullResponse(): void
    {
        $data = MovementFixtures::data();
        $db = $this->createStub(Connection::class);
        $db->method('fetchAllAssociative')->willReturn([]);
        $weather = new RegionalWeather(new WeatherRegions(MovementFixtures::sharedDataDir()), new WeatherStore($db), 1000);
        $wind = new MovementWind($data, $weather);
        $pilot = new VoyageEvaluator($data, $wind);
        $p = new Pose(219300, -55660, M_PI / 2, 0);
        $hull = $data->hull('hero-merchant') ?? throw new \LogicException();
        foreach ([0, 1000] as $load) {
            $mark = ['x' => $p->x + 540, 'z' => $p->z];
            $course = new VoyageCourse(1, $data->seaSceneId(), 1, MovementFixtures::T0, $p, [$mark], 'full', $hull->id, $load);
            $cp = VoyageCheckpoint::start($course);
            $plan = $pilot->plan($course, $cp, 1, 1, 1);
            self::assertSame('reefed', $plan->intent->sails);
            self::assertSame(5000, $plan->legs[0]->ms);
            self::assertSame('full', $plan->legs[1]->drive);
            $tau = Sailing::responseTimeSec($hull, $data->voyage(), Sailing::inertia(Sailing::massRatio($hull, $load / 1000)), 'furled', true);
            $pose = $p;
            $drives = [];
            while ($cp->sailing() && $cp->step < 4) {
                $step = $pilot->step($course, $cp);
                foreach ($step->legs as $leg) {
                    if (null !== $leg->drive && end($drives) !== $leg->drive) {
                        $drives[] = $leg->drive;
                    }
                    if ('furled' === end($drives)) {
                        self::assertSame(0.0, $leg->vt);
                        self::assertEqualsWithDelta($tau, $leg->tau, 1e-6);
                        $runOut = $data->voyage()->groundScale * $tau * ($pose->v - $data->tuning()->stopSpeedMs);
                        self::assertEqualsWithDelta($mark['x'] - $pose->x, $runOut, 0.1);
                    }
                    $pose = Trajectory::advance($pose, $leg, $leg->ms / 1000);
                }
                $cp = $step->next;
            }
            self::assertSame(['reefed', 'full', 'reefed', 'furled'], $drives);
            self::assertSame(VoyageCheckpoint::ARRIVED, $cp->status);
            // Inspect the actual last leg, before the plan evaluator holds the endpoint at zero.
            self::assertLessThanOrEqual($data->tuning()->stopSpeedMs, $pose->v);
            self::assertSame($pose->x, $cp->pose->x);
            self::assertSame($pose->z, $cp->pose->z);
            self::assertLessThanOrEqual($data->tuning()->stopRadiusM, hypot($mark['x'] - $pose->x, $mark['z'] - $pose->z));
        }
    }

    public function testAWideTurnReacquiresAnIntermediateMarkAsternWithoutCircling(): void
    {
        $data = MovementFixtures::data();
        $db = $this->createStub(Connection::class);
        $db->method('fetchAllAssociative')->willReturn([]);
        $weather = new RegionalWeather(new WeatherRegions(MovementFixtures::sharedDataDir()), new WeatherStore($db), 1000);
        $pilot = new VoyageEvaluator($data, new MovementWind($data, $weather));
        $p = new Pose(219300, -55660, 3 * M_PI / 2, 5);
        $route = [['x' => $p->x + 60, 'z' => $p->z], ['x' => $p->x + 660, 'z' => $p->z]];
        $course = new VoyageCourse(1, $data->seaSceneId(), 1, MovementFixtures::T0, $p, $route, 'full', 'three-mast-trader', 1000);
        $start = VoyageCheckpoint::start($course);
        $step = $pilot->step($course, $start);
        self::assertSame(1, $step->next->index);
        $pass = Trajectory::evaluate($start->t, $p, $step->legs, $step->passes[0]['atMs']);
        self::assertLessThanOrEqual($data->tuning()->waypointArriveM, hypot($route[0]['x'] - $pass->x, $route[0]['z'] - $pass->z));
        self::assertGreaterThan(1, $pass->v);
    }

    public function testAReplacementMarkInsideTheOldArrivalCircleCannotStopAMovingShipInstantly(): void
    {
        $data = MovementFixtures::data();
        $db = $this->createStub(Connection::class);
        $db->method('fetchAllAssociative')->willReturn([]);
        $weather = new RegionalWeather(new WeatherRegions(MovementFixtures::sharedDataDir()), new WeatherStore($db), 1000);
        $pilot = new VoyageEvaluator($data, new MovementWind($data, $weather));
        $p = new Pose(219300, -55660, M_PI / 2, 5);
        $mark = ['x' => $p->x + 30, 'z' => $p->z];
        $course = new VoyageCourse(1, $data->seaSceneId(), 1, MovementFixtures::T0, $p, [$mark], 'full', 'hero-merchant', 0);
        $start = VoyageCheckpoint::start($course);
        $plan = $pilot->plan($course, $start, 1, 1, 1);
        self::assertSame('furled', $plan->legs[0]->drive);
        self::assertGreaterThan(4, $plan->evaluate($start->t + 1000)->v);
        $end = $pilot->at($course, $start, $start->t + 180000);
        self::assertSame(VoyageCheckpoint::ARRIVED, $end->status);
        self::assertLessThanOrEqual(5, hypot($mark['x'] - $end->pose->x, $mark['z'] - $end->pose->z));
    }

    public function testUpwindVoyageBeatsContinuousRowingAndResumesOnTheSameBoard(): void
    {
        $data = MovementFixtures::data();
        $hull = $data->hull('hero-merchant') ?? throw new \LogicException();
        $db = $this->createStub(Connection::class);
        $db->method('fetchAllAssociative')->willReturn([]);
        $weather = new RegionalWeather(new WeatherRegions(MovementFixtures::sharedDataDir()), new WeatherStore($db), 1000);
        $wind = new MovementWind($data, $weather);
        $pilot = new VoyageEvaluator($data, $wind);
        // The unpublished regional forecast gives a 12-knot northwesterly here.
        $p = new Pose(219300, -55660, deg2rad(315), 0);
        $end = ['x' => $p->x - 3600, 'z' => $p->z + 3600];
        $course = new VoyageCourse(1, $data->seaSceneId(), 1, MovementFixtures::T0, $p, [$end], 'full', $hull->id, 1000);
        $start = VoyageCheckpoint::start($course);
        $underOars = $course->lengthM() / ($data->voyage()->groundScale * Sailing::rowingTarget($hull, 1));
        $estimate = $pilot->at($course, $start, $start->t)->remainingSeconds;
        self::assertNotNull($estimate);
        self::assertLessThan($underOars, $estimate);
        $cp = $start;
        $port = $starboard = false;
        while ($cp->sailing() && $cp->step < 40) {
            $step = $pilot->step($course, $cp);
            $delta = Sailing::angleDelta($p->h, $step->next->pose->h);
            $port = $port || $delta < -0.5;
            $starboard = $starboard || $delta > 0.5;
            $cross = ($cp->pose->x - $p->x + $cp->pose->z - $p->z) / sqrt(2);
            self::assertLessThan(1500, abs($cross));
            if (6 === $cp->step) {
                $rejoined = new VoyageEvaluator($data, $wind);
                $checkpoint = VoyageCheckpoint::fromArray($cp->toArray());
                $later = $cp->t + 45000;
                self::assertEquals($pilot->at($course, $start, $later)->pose, $rejoined->at($course, $checkpoint, $later)->pose);
            }
            $cp = $step->next;
        }
        self::assertTrue($port && $starboard);
        self::assertSame(VoyageCheckpoint::ARRIVED, $cp->status);
        self::assertNotNull($cp->endedAtMs);
        $elapsed = ($cp->endedAtMs - $course->t0) / 1000;
        self::assertLessThan($underOars, $elapsed);
        self::assertEqualsWithDelta($estimate, $elapsed, 0.1 * $elapsed);
    }
}
