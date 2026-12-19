<?php

declare(strict_types=1);

namespace App\Tests\Unit\Movement;

use App\Movement\CoastGuard;
use App\Movement\Intent;
use App\Movement\MovementData;
use App\Movement\MovementException;
use App\Movement\MovementWind;
use App\Movement\Plan;
use App\Movement\PlannedPath;
use App\Movement\Pose;
use App\Movement\StraightRouteLegs;
use App\Movement\Trajectory;
use App\Movement\VoyageCheckpoint;
use App\Movement\VoyageCourse;
use App\Movement\VoyageEvaluator;
use App\Movement\Wind;
use App\Weather\RegionalWeather;
use App\Weather\WeatherRegions;
use App\Weather\WeatherStore;
use Doctrine\DBAL\Connection;
use PHPUnit\Framework\Attributes\DataProvider;
use PHPUnit\Framework\TestCase;

final class HarbourPilotTest extends TestCase
{
    public function testCachedLocalClearanceMatchesTheFullBandScanAcrossCellBoundariesAndEvictions(): void
    {
        $guard = MovementFixtures::data()->coastGuard();
        foreach ([[-991104, 601276], [-243016, 829822], [-991104, 601276]] as [$east, $north]) {
            for ($k = -4; $k <= 4; ++$k) {
                foreach ([-0.001, 0.0, 0.001] as $epsilon) {
                    $x = 512 * (floor($east / 512) + $k) + $epsilon;
                    $z = 512 * (floor($north / 512) - $k) - $epsilon;
                    $room = $guard->clearance($x, $z, 520.0);
                    foreach ([31.0, 95.0, 512.0] as $radius) {
                        self::assertEqualsWithDelta(min($radius, $room), $guard->clearance($x, $z, $radius), 1e-8);
                    }
                }
            }
        }
    }

    public function testAShipWithinTheSeteMarginCanLeaveButCannotUseTheMarginForAWholeVoyage(): void
    {
        $data = MovementFixtures::data();
        $hull = $data->hull('hero-merchant') ?? throw new \LogicException();
        $legs = new StraightRouteLegs($data);
        $start = new Pose(-991053.206, 601098.969, 0, 0);
        $exit = [['x' => -991014.0, 'z' => 601007.0]];
        self::assertSame($exit, $legs->route($start, $exit, $hull));
        $this->sail($start, $exit, true);
        $this->expectException(MovementException::class);
        $legs->route($start, [['x' => -991068.0, 'z' => 601147.0]], $hull);
    }

    public function testTheLoadedBrigCanRowParallelToTheSeteBreakwaterButCannotCutAcrossIt(): void
    {
        $data = MovementFixtures::data();
        $guard = $data->coastGuard();
        $hull = $data->hull('hero-merchant') ?? throw new \LogicException();
        $wind = new Wind(1, 315, 12, 'breeze', 60_000);
        $heading = 161.501;
        $start = new Pose(-991079.858, 601178.629, deg2rad($heading), 0.9);
        $pilot = $data->planner();
        $oars = new Intent(1, $heading, 'furled', true);
        $pass = $pilot->plan(0, $start, $oars, $hull, 1, $wind, 60_000);
        self::assertSame(PlannedPath::OPEN, $pass->end);
        $min = INF;
        for ($t = 0; $t <= $pass->endMs; $t += 250) {
            $p = $pass->evaluate($t);
            self::assertNull($guard->check($p->x, $p->z));
            $min = min($min, $guard->clearance($p->x, $p->z, 50));
        }
        self::assertGreaterThan(23, $min);
        self::assertLessThan(25, $min);
        $fast = $pilot->plan(0, $start, new Intent(1, $heading, 'full', true), $hull, 1, $wind, 60_000);
        self::assertSame(CoastGuard::COAST, $fast->end);
        $closer = new Pose(-991085.548, 601176.725, deg2rad($heading), 0.9);
        $blocked = $pilot->plan(0, $closer, $oars, $hull, 1, $wind, 60_000);
        self::assertSame(CoastGuard::COAST, $blocked->end);
        $end = $blocked->evaluate($blocked->endMs);
        self::assertGreaterThan(19, $guard->clearance($end->x, $end->z, 50));
        // Change heading while still making way. Centre clearance alone would
        // allow a bow-first turn several metres farther into the bank.
        $turn = $pilot->plan(0, $start, new Intent(1, $heading + 75, 'furled', true), $hull, 1, $wind, 60_000);
        self::assertSame(CoastGuard::COAST, $turn->end);
        $p = $turn->evaluate($turn->endMs);
        self::assertGreaterThan(22, $guard->clearance($p->x, $p->z, 50));
        self::assertGreaterThanOrEqual(20, $guard->clearance($p->x + 11 * sin($p->h), $p->z + 11 * cos($p->h), 50));
    }

    /** @return iterable<string, array{Pose, non-empty-list<array{x: float,z: float}>}> */
    public static function passages(): iterable
    {
        // Original chart routes, including a bend only 38.6 m from the quay.
        yield 'Marghera' => [new Pose(-243016, 829822, -1.96289773, 0), [
            ['x' => -242979, 'z' => 829811],
            ['x' => -242638, 'z' => 829975],
            ['x' => -242469, 'z' => 830051],
        ]];
        yield 'Sète' => [new Pose(-991104, 601276, -M_PI / 4, 0), [
            ['x' => -991014, 'z' => 601007],
            ['x' => -990881, 'z' => 600579],
            ['x' => -991070, 'z' => 600429],
            ['x' => -991532, 'z' => 600334],
        ]];
    }

    /** @param non-empty-list<array{x: float,z: float}> $outward */
    #[DataProvider('passages')]
    public function testTheOfflinePilotRowsAroundTheBreakwatersInBothDirections(Pose $start, array $outward): void
    {
        $this->sail($start, $outward, true);
        $last = array_pop($outward);
        $inward = [...array_reverse($outward), ['x' => $start->x, 'z' => $start->z]];
        $heading = atan2($inward[0]['x'] - $last['x'], $inward[0]['z'] - $last['z']);
        $this->sail(new Pose($last['x'], $last['z'], $heading, 0), $inward, false);
    }

    public function testThePilotLinesUpBeforeGatheringWayAndCorrectsDriftAtAHeadland(): void
    {
        // The straight legs pass validation, but the original wide turns
        // stopped at the coast off Istanbul and on approach to Valencia.
        $this->sail(new Pose(1224321, 333960, -M_PI / 4, 0), [
            ['x' => 1225316, 'z' => 333876],
        ], false);
        $this->sail(new Pose(-1342958, 163797, -2.2205105668876253, 0), [
            ['x' => -1343445, 'z' => 163427],
            ['x' => -1342979, 'z' => 162578],
        ], false);
    }

    public function testFastOpenApproachShedsWayBeforeTheBarcelonaBend(): void
    {
        $data = MovementFixtures::data();
        $hull = $data->hull('hero-merchant') ?? throw new \LogicException();
        $pilot = $this->pilot($data);
        $start = new Pose(-1124581, 375624, 2.1546293923, 0);
        $route = [
            ['x' => -1124248.0, 'z' => 375404.0],
            ['x' => -1124252.0, 'z' => 374790.0],
        ];
        $course = new VoyageCourse(1, $data->seaSceneId(), 1, MovementFixtures::T0, $start, $route, 'full', $hull->id, 1000);
        // Under sail the unblocked first step used to leave 3.53 m/s of
        // momentum towards the quay, too much to clear it on the next turn.
        $step = $pilot->step($course, VoyageCheckpoint::start($course));
        self::assertSame('reefed', $step->legs[0]->drive);
        self::assertSame('oars', $step->legs[1]->drive);
        self::assertLessThan($hull->rowingSpeedMs, $step->next->pose->v);
        self::assertSame(0, $step->next->index);
        $this->sail($start, $route, false);
    }

    public function testAStationaryTurnOffSeteResumesDriveBeforeTheNextStep(): void
    {
        $data = MovementFixtures::data();
        $start = new Pose(-991532, 600334, deg2rad(155), 0);
        $route = [['x' => $start->x, 'z' => $start->z - 5000]];
        $course = new VoyageCourse(1, $data->seaSceneId(), 1, MovementFixtures::T0, $start, $route, 'full', 'hero-merchant', 1000);
        $step = $this->pilot($data)->step($course, VoyageCheckpoint::start($course));
        self::assertSame('furled', $step->legs[0]->drive);
        self::assertGreaterThan(50.0, $step->next->sailedM);
    }

    public function testShippingTheOarsKeepsTheSameClearanceAlongTheSeteBreakwater(): void
    {
        $data = MovementFixtures::data();
        $pilot = $this->pilot($data);
        $heading = deg2rad(161.501);
        $start = new Pose(-991079.858, 601178.629, $heading, 0.3);
        $route = [['x' => $start->x + 100 * sin($heading), 'z' => $start->z + 100 * cos($heading)]];
        $course = new VoyageCourse(1, $data->seaSceneId(), 1, MovementFixtures::T0, $start, $route, 'full', 'hero-merchant', 1000);
        // Reapplying a powered correction at the braking point used to
        // generate 32 consecutive one-millisecond legs and overshoot the mark.
        $step = $pilot->step($course, VoyageCheckpoint::start($course));
        self::assertSame(['oars', 'furled'], array_map(static fn ($leg) => $leg->drive, $step->legs));
        self::assertLessThan(100.0, $step->next->sailedM);
        $finish = $pilot->step($course, $step->next);
        self::assertSame(VoyageCheckpoint::ARRIVED, $finish->next->status);
        self::assertEqualsWithDelta(100, $finish->next->sailedM, 1);
    }

    public function testABrigCanStillTurnWhileBrakingIntoBeirut(): void
    {
        $this->sail(new Pose(1799288, -456124, -1.1071487177940904, 5), [
            ['x' => 1799212.0, 'z' => -456086.0],
        ], false);
    }

    public function testEmergencyBrakingPreservesMomentumToTheLastClearSample(): void
    {
        $data = MovementFixtures::data();
        $pilot = $this->pilot($data);
        $start = new Pose(-1124216.21, 375383, 2.1546293923, 3.535);
        $route = [['x' => -1124252.0, 'z' => 374790.0]];
        $course = new VoyageCourse(1, $data->seaSceneId(), 1, MovementFixtures::T0, $start, $route, 'full', 'hero-merchant', 1000);
        $cp = VoyageCheckpoint::start($course);
        $step = $pilot->step($course, $cp);
        self::assertSame(VoyageCheckpoint::STOPPED, $step->next->status);
        self::assertSame('furled', $step->legs[0]->drive);
        self::assertGreaterThan(0.0, $step->next->sailedM);
        $moving = $pilot->plan($course, $cp, 1, 1, 1)->evaluate($cp->t + 500);
        self::assertGreaterThan(0.0, $moving->v);
        self::assertLessThan($start->v, $moving->v);
        $p = $step->next->pose;
        self::assertGreaterThanOrEqual(30.0, $data->coastGuard()->clearance($p->x, $p->z, 50.0));
    }

    public function testAnUnavoidableBankHoldsAtTheLastVerifiedPose(): void
    {
        $data = MovementFixtures::data();
        $hull = $data->hull('hero-merchant') ?? throw new \LogicException();
        $pilot = $this->pilot($data);
        // Already moving straight at the breakwater when the new course is set.
        $start = new Pose(-991053.206, 601098.969, deg2rad(251.501), 5);
        $route = (new StraightRouteLegs($data))->route($start, [['x' => -991014.0, 'z' => 601007.0]], $hull);
        $course = new VoyageCourse(1, $data->seaSceneId(), 1, MovementFixtures::T0, $start, $route, 'full', $hull->id, 1000);
        $from = VoyageCheckpoint::start($course);
        $step = $pilot->step($course, $from);
        self::assertSame(VoyageCheckpoint::STOPPED, $step->next->status);
        self::assertSame(CoastGuard::COAST, $step->next->end);
        self::assertSame([], $step->legs);
        $plan = $pilot->plan($course, $from, 1, 1, 1);
        self::assertSame('furled', $plan->intent->sails);
        self::assertFalse($plan->intent->rowing);
        self::assertSame(0.0, $step->next->pose->v);
        self::assertSame($start->x, $step->next->pose->x);
        self::assertSame($start->z, $step->next->pose->z);
    }

    private function pilot(MovementData $data): VoyageEvaluator
    {
        $db = $this->createStub(Connection::class);
        $db->method('fetchAllAssociative')->willReturn([]);
        $weather = new RegionalWeather(new WeatherRegions(MovementFixtures::sharedDataDir()), new WeatherStore($db), 1000);

        return new VoyageEvaluator($data, new MovementWind($data, $weather));
    }

    /** @param non-empty-list<array{x: float,z: float}> $outward */
    private function sail(Pose $start, array $outward, bool $departing): void
    {
        $data = MovementFixtures::data();
        $guard = $data->coastGuard();
        $hull = $data->hull('hero-merchant') ?? throw new \LogicException();
        $pilot = $this->pilot($data);
        $route = (new StraightRouteLegs($data))->route($start, $outward, $hull);
        $course = new VoyageCourse(1, $data->seaSceneId(), 1, MovementFixtures::T0, $start, $route, 'full', $hull->id, 1000);
        $cp = VoyageCheckpoint::start($course);
        $plan = $pilot->plan($course, $cp, 1, 1, 1);
        if ($departing) {
            self::assertTrue($plan->intent->rowing);
            self::assertSame('furled', $plan->intent->sails);
            self::assertSame('oars', Plan::fromArray($plan->toArray())->legs[0]->drive);
            $legs = $plan->toArray(false)['legs'];
            self::assertIsArray($legs);
            self::assertIsArray($legs[0]);
            self::assertArrayNotHasKey('drive', $legs[0]);
        }
        self::assertSame(0, $pilot->at($course, $cp, $cp->t + 1)->index, 'Do not skip the first bend.');
        for ($i = 0; $i < 25 && $cp->sailing(); ++$i) {
            $step = $pilot->step($course, $cp);
            for ($ms = 0; $ms <= 30000; $ms += 1000) {
                $p = Trajectory::evaluate($cp->t, $cp->pose, $step->legs, $cp->t + $ms);
                self::assertNull($guard->check($p->x, $p->z));
                self::assertGreaterThan(20.0, $guard->clearance($p->x, $p->z, 50.0));
                if ($i < 2) {
                    $seen = $plan->evaluate($cp->t + $ms);
                    self::assertEqualsWithDelta($p->x, $seen->x, 1e-6);
                    self::assertEqualsWithDelta($p->z, $seen->z, 1e-6);
                }
            }
            $cp = $step->next;
        }
        self::assertSame(VoyageCheckpoint::ARRIVED, $cp->status);
        self::assertSame(\count($route), $cp->index);
        $last = $outward[array_key_last($outward)];
        $radius = $departing ? $data->tuning()->waypointArriveM : $data->tuning()->channelArriveM;
        self::assertLessThanOrEqual($radius, hypot($last['x'] - $cp->pose->x, $last['z'] - $cp->pose->z));
    }
}
