<?php

declare(strict_types=1);

namespace App\Tests\Unit\Movement;

use App\Movement\MovementWind;
use App\Movement\Pose;
use App\Movement\Sailing;
use App\Movement\StraightRouteLegs;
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
