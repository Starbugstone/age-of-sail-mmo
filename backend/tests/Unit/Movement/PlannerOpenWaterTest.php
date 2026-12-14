<?php

declare(strict_types=1);

namespace App\Tests\Unit\Movement;

use App\Movement\CoastGuard;
use App\Movement\Hull;
use App\Movement\Intent;
use App\Movement\PlannedPath;
use App\Movement\Pose;
use App\Movement\Trajectory;
use App\Movement\Wind;
use PHPUnit\Framework\TestCase;

/**
 * Planner skips coast sampling when no sample can reach the coast or the chart edge
 * (Planner::farFromEverything). That shortcut must never change a plan: wherever it applies,
 * the sampled check would have kept every leg.
 */
final class PlannerOpenWaterTest extends TestCase
{
    public function testEdgeRoomIsTheDistanceInsideTheEdgeMargin(): void
    {
        $coast = MovementFixtures::data()->coastGuard();
        // The western edge margin ends at x = -1929720 (CoastGuardTest).
        self::assertEqualsWithDelta(1.0, $coast->edgeRoom(-1929719, -200000), 1.5);
        self::assertLessThan(0, $coast->edgeRoom(-1929721, -200000));
        self::assertLessThan(0, $coast->edgeRoom(0, -1001800));
        self::assertGreaterThan(900_000, $coast->edgeRoom(0, 0));
    }

    public function testSkippingTheCoastSamplesNeverChangesAPlan(): void
    {
        $data = MovementFixtures::data();
        $planner = $data->planner();
        $coast = $data->coastGuard();
        $tuning = $data->tuning();
        $voyage = $data->voyage();
        $hull = $data->hull('hero-merchant') ?? throw new \LogicException('hero-merchant missing');
        $t0 = MovementFixtures::T0;
        mt_srand(11);
        $fast = 0;
        $near = 0;
        // Open Ionian water off Calabria, then a line of starts walking up to the Almería shore.
        $starts = [];
        for ($i = 0; $i < 120; ++$i) {
            $starts[] = [mt_rand(120_000, 240_000), mt_rand(-80_000, 120_000)];
        }
        for ($d = 0; $d < 4000; $d += 100) {
            $starts[] = [-1531602, -130436 - $d];
        }
        foreach ($starts as $i => [$x, $z]) {
            $start = new Pose($x, $z, mt_rand(0, 6283) / 1000, mt_rand(0, 70) / 10);
            if (null !== $coast->check($start->x, $start->z)) {
                continue;
            }
            $wind = new Wind(1, mt_rand(0, 359), mt_rand(4, 30), 'breeze', $t0 + 60_000);
            $intent = new Intent(1, mt_rand(0, 359), 0 === $i % 3 ? 'reefed' : 'full', false);
            $path = $planner->plan($t0, $start, $intent, $hull, 0.0, $wind, $t0 + 50_000);
            if (!self::far($path, $hull, $coast)) {
                ++$near;
                continue;
            }
            ++$fast;
            self::assertSame(PlannedPath::OPEN, $path->end);
            // The planner's own sampled check, at its own stride: nothing to clip.
            $top = max($hull->maxSpeedMs, $path->start->v) * max($voyage->groundScale, $voyage->hardTurnScale);
            $stepMs = max(1, min($tuning->coastSampleMs, (int) floor($tuning->coastSampleMaxM / $top * 1000)));
            $room = $coast->clearance($path->start->x, $path->start->z, $hull->shoreClearanceM);
            for ($t = $path->t0; $t < $path->endMs;) {
                $t = min($t + $stepMs, $path->endMs);
                $p = $path->evaluate($t);
                self::assertNull($coast->check($p->x, $p->z));
                self::assertGreaterThanOrEqual($room - 1e-6, $coast->clearance($p->x, $p->z, $hull->shoreClearanceM));
            }
        }
        self::assertGreaterThan(40, $fast, 'The shortcut applies in open water.');
        self::assertGreaterThanOrEqual(3, $near, 'Some starts are close enough to sample.');
    }

    /** The shortcut's condition, recomputed from the returned (unclipped) plan. */
    private static function far(PlannedPath $path, Hull $hull, CoastGuard $coast): bool
    {
        $reach = 0.0;
        $p = $path->start;
        foreach ($path->legs as $leg) {
            $reach += $leg->s * max($p->v, $leg->vt) * $leg->ms / 1000;
            $p = Trajectory::advance($p, $leg, $leg->ms / 1000);
        }
        $radius = $reach + $hull->shoreClearanceM + 1.0;

        return $coast->edgeRoom($path->start->x, $path->start->z) > $reach + 1.0
            && $coast->clearance($path->start->x, $path->start->z, $radius) >= $radius;
    }
}
