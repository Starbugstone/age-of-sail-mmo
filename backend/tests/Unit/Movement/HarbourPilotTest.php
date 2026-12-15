<?php

declare(strict_types=1);

namespace App\Tests\Unit\Movement;

use App\Movement\CoastGuard;
use App\Movement\Intent;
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

    /** @param non-empty-list<array{x: float,z: float}> $outward */
    private function sail(Pose $start, array $outward, bool $departing): void
    {
        $data = MovementFixtures::data();
        $guard = $data->coastGuard();
        $hull = $data->hull('hero-merchant') ?? throw new \LogicException();
        $db = $this->createStub(Connection::class);
        $db->method('fetchAllAssociative')->willReturn([]);
        $weather = new RegionalWeather(new WeatherRegions(MovementFixtures::sharedDataDir()), new WeatherStore($db), 1000);
        $pilot = new VoyageEvaluator($data, new MovementWind($data, $weather));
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
