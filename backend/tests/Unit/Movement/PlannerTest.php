<?php

declare(strict_types=1);

namespace App\Tests\Unit\Movement;

use App\Movement\CoastGuard;
use App\Movement\Hull;
use App\Movement\Intent;
use App\Movement\Leg;
use App\Movement\MovementData;
use App\Movement\PlannedPath;
use App\Movement\Planner;
use App\Movement\Pose;
use App\Movement\Sailing;
use App\Movement\Tuning;
use App\Movement\Wind;
use PHPUnit\Framework\TestCase;

final class PlannerTest extends TestCase
{
    private const T0 = MovementFixtures::T0;

    private MovementData $data;
    private Planner $planner;
    private Tuning $tuning;
    private Hull $brig;
    /** Wind from 244° at 13 kn until T0 + 60 s. */
    private Wind $wind;

    protected function setUp(): void
    {
        $this->data = MovementFixtures::data();
        $this->planner = $this->data->planner();
        $this->tuning = $this->data->tuning();
        $this->brig = $this->data->hull('hero-merchant') ?? throw new \LogicException('hero-merchant missing');
        $this->wind = $this->data->windClock()->at(self::T0);
    }

    public function testTurnLandsOnTheTargetHeadingAtTheCruisingRate(): void
    {
        foreach ([[0.07516, 2.0, 90.0], [0.07516, 0.0, 60.0], [0.07516, 3.0, 200.0], [6.1, 4.0, 10.0], [3.0, 6.0, 2.0]] as [$h, $v, $target]) {
            $path = $this->plan(new Pose(377202, 66792, $h, $v), new Intent(1, $target, 'full', false));
            $turn = array_values(array_filter($path->legs, static fn (Leg $l): bool => 0.0 !== $l->w));
            self::assertNotEmpty($turn);
            $turnMs = array_sum(array_map(static fn (Leg $l): int => $l->ms, $turn));
            $after = $path->evaluate(self::T0 + $turnMs);
            self::assertEqualsWithDelta(0.0, Sailing::angleDelta($after->h, deg2rad($target)), 1e-5, "turn to {$target}°");

            $authority = Sailing::clamp(0.04 + $v / (0.49 * $this->brig->maxSpeedMs), $this->tuning->minHelmAuthority, 1);
            $rate = Sailing::cruisingYawRate($this->brig, 0) * $authority;
            $delta = abs(Sailing::angleDelta(round($h, 6), deg2rad($target)));
            self::assertGreaterThanOrEqual($delta / $rate * 1000, $turnMs, 'The turn is not faster than cruising yaw × authority.');
            foreach ($turn as $leg) {
                self::assertLessThanOrEqual($rate + 1e-6, abs($leg->w));
                self::assertLessThanOrEqual(deg2rad($this->tuning->turnChunkDeg) + 1e-6, abs($leg->w) * $leg->ms / 1000);
                self::assertGreaterThanOrEqual(1.35, $leg->s);
                self::assertLessThanOrEqual(4.3, $leg->s);
                if ($v >= 4) {
                    self::assertSame(4.3, $leg->s, 'A fast ship carries its ground speed through the turning arc.');
                }
            }
            $cruise = $path->legs[\count($path->legs) - 1];
            self::assertSame(0.0, $cruise->w);
            self::assertSame(4.3, $cruise->s);
        }
    }

    public function testPlansAreContinuousAndEndAtT0PlusTheirLegs(): void
    {
        $first = $this->plan(new Pose(377202, 66792, 0.07516, 0), new Intent(1, 120, 'full', false));
        $at = self::T0 + 7321;
        $second = $this->planner->plan($at, $first->evaluate($at), new Intent(2, 300, 'reefed', true), $this->brig, 0, $this->wind, $at + 35000);
        self::assertEquals($first->evaluate($at)->rounded()->toArray(), $second->start->toArray());
        self::assertSame($at, $second->t0);

        foreach ([$first, $second] as $path) {
            self::assertSame($path->t0 + array_sum(array_map(static fn (Leg $l): int => $l->ms, $path->legs)), $path->endMs);
            foreach ($path->legs as $leg) {
                self::assertGreaterThan(0, $leg->ms);
                self::assertGreaterThan(0, $leg->tau);
                self::assertSame(round($leg->vt, 6), $leg->vt);
                self::assertSame(round($leg->w, 6), $leg->w);
            }
            self::assertSame(round($path->start->x, 3), $path->start->x);
            self::assertSame(round($path->start->h, 6), $path->start->h);
            self::assertSame(round($path->start->v, 4), $path->start->v);
        }
        self::assertSame(PlannedPath::OPEN, $first->end);
        self::assertSame(self::T0 + $this->tuning->segmentMaxMs, $first->endMs);
    }

    public function testNeverCrossesTheLeaseButRunsThroughWeatherSteps(): void
    {
        $leased = $this->planner->plan(self::T0, new Pose(377202, 66792, 0.07516, 3), new Intent(1, 90, 'full', false), $this->brig, 0, $this->wind, self::T0 + 1500);
        self::assertSame(self::T0 + 1500, $leased->endMs);
        self::assertSame(PlannedPath::LEASE, $leased->end);

        // A plan keeps its start wind past the next step; the next plan reads the new wind.
        $t0 = $this->wind->nextChangeMs - 4000;
        $through = $this->planner->plan($t0, new Pose(377202, 66792, 0.07516, 3), new Intent(1, 0, 'full', false), $this->brig, 0, $this->data->windClock()->at($t0), $t0 + 50000);
        self::assertSame($t0 + $this->tuning->segmentMaxMs, $through->endMs);
        self::assertSame(PlannedPath::OPEN, $through->end);
        self::assertGreaterThan(0.0, $through->evaluate($through->endMs - 1)->v, 'Still under way at the plan end.');
    }

    public function testHeadingIntoTheWindLosesSpeed(): void
    {
        $start = new Pose(377202, 66792, deg2rad(244), 4.0);
        $intoWind = $this->plan($start, new Intent(1, 244, 'full', false));
        $beamReach = $this->plan(new Pose(377202, 66792, deg2rad(154), 4.0), new Intent(1, 154, 'full', false));
        self::assertSame(0.0, $intoWind->legs[0]->vt);
        $end = self::T0 + 20000;
        self::assertLessThan(1.0, $intoWind->evaluate($end)->v);
        self::assertGreaterThan(4.0, $beamReach->evaluate($end)->v);

        // A tack from 200° to 290° turns through the no-go sector, so some chunks have no drive.
        $tack = $this->plan(new Pose(377202, 66792, deg2rad(200), 4.0), new Intent(1, 290, 'full', false));
        self::assertContains(0.0, array_map(static fn (Leg $l): float => $l->vt, $tack->legs));
    }

    public function testStopsOffshoreWhenAimedAtLand(): void
    {
        $path = $this->plan(new Pose(-1531602, -130436, 0, 5), new Intent(1, 0, 'full', false));
        self::assertSame(CoastGuard::COAST, $path->end);
        self::assertLessThan(self::T0 + 30000, $path->endMs);
        $final = $path->evaluate($path->endMs);
        self::assertFalse($final->moving);
        self::assertSame(0.0, $final->v);
        self::assertFalse($this->data->coastGuard()->onLand($final->x, $final->z));
        $room = $this->data->coastGuard()->clearance($final->x, $final->z, 100);
        self::assertGreaterThanOrEqual($this->brig->shoreClearanceM, $room);
        self::assertLessThan($this->brig->shoreClearanceM + $this->tuning->coastSampleMaxM, $room);
    }

    public function testAHeadingAcrossANarrowLagoonIslandIsClippedEvenWithWaterOnBothSides(): void
    {
        // Northbound across a 14 m strip of land south of Venice. The client
        // supplies only a heading. The server checks its own chart and hull.
        $guard = $this->data->coastGuard();
        self::assertFalse($guard->onLand(-233260, 825743));
        self::assertTrue($guard->onLand(-233260, 825910));
        self::assertFalse($guard->onLand(-233260, 826150));
        $path = $this->plan(new Pose(-233260, 825743, 0, 5), new Intent(1, 0, 'full', false));
        self::assertSame(CoastGuard::COAST, $path->end);
        $end = $path->evaluate($path->endMs);
        self::assertGreaterThan(825743, $end->z);
        self::assertLessThan(825903, $end->z);
        self::assertGreaterThanOrEqual($this->brig->shoreClearanceM, $guard->clearance($end->x, $end->z, 100));
        self::assertFalse($end->moving);
    }

    public function testAnOldGroundedShipCanTurnAndRowAwayWithoutMovingCloser(): void
    {
        $trapped = new Pose(-1531602, -130088, 0, 0);
        $blocked = $this->plan($trapped, new Intent(1, 0, 'furled', true));
        self::assertSame(CoastGuard::COAST, $blocked->end);
        $away = new Intent(2, 180, 'furled', false);
        $turn = $this->plan($trapped, $away);
        $turned = $turn->evaluate($turn->endMs);
        self::assertSame(0.0, $turned->v);
        self::assertEqualsWithDelta(M_PI, $turned->h, 0.0001);
        $depart = $this->plan($turned, new Intent(3, 180, 'furled', true));
        self::assertSame(PlannedPath::OPEN, $depart->end);
        self::assertLessThan($trapped->z - 30, $depart->evaluate($depart->endMs)->z);
    }

    public function testStopsInsideTheChartEdgeMargin(): void
    {
        $path = $this->plan(new Pose(-1929470, -200000, deg2rad(270), 5), new Intent(1, 270, 'full', false));
        self::assertSame(CoastGuard::EDGE, $path->end);
        $final = $path->evaluate($path->endMs);
        self::assertLessThanOrEqual(1929870 - $this->tuning->edgeMarginM, -$final->x);
        self::assertGreaterThan(1929870 - $this->tuning->edgeMarginM - 25, -$final->x);
    }

    public function testHoldWithFurledSailsDecelerates(): void
    {
        $start = new Pose(377202, 66792, 1.0, 5.0);
        $path = $this->plan($start, Intent::hold(1.0));
        self::assertCount(1, $path->legs);
        $leg = $path->legs[0];
        self::assertSame(0.0, $leg->w);
        self::assertSame(0.0, $leg->vt);
        self::assertSame(13 * 0.4, $leg->tau, 'Furled canvas shortens the coast-down time.');
        $speeds = array_map(fn (int $s): float => $path->evaluate(self::T0 + $s * 1000)->v, [0, 5, 10, 20, 29]);
        for ($i = 1; $i < \count($speeds); ++$i) {
            self::assertLessThan($speeds[$i - 1], $speeds[$i]);
        }
        self::assertLessThan(0.05, $speeds[4]);
        self::assertEqualsWithDelta(1.0, $path->evaluate($path->endMs)->h, 1e-6);
    }

    public function testRowingGivesWayWithoutWind(): void
    {
        $path = $this->plan(new Pose(377202, 66792, deg2rad(244), 0), new Intent(1, 244, 'furled', true));
        self::assertEqualsWithDelta(1.2, $path->legs[0]->vt, 1e-6);
    }

    private function plan(Pose $start, Intent $intent): PlannedPath
    {
        return $this->planner->plan(self::T0, $start, $intent, $this->brig, 0, $this->wind, self::T0 + 35000);
    }
}
