<?php

declare(strict_types=1);

namespace App\Tests\Unit\Movement;

use App\Movement\Hull;
use App\Movement\Leg;
use App\Movement\PlannedPath;
use App\Movement\Pose;
use App\Movement\ShipContact;
use App\Movement\Trajectory;
use PHPUnit\Framework\TestCase;

final class ShipContactTest extends TestCase
{
    private const T = MovementFixtures::T0;
    private Hull $brig;
    private Hull $coaster;

    protected function setUp(): void
    {
        $data = MovementFixtures::data();
        $this->brig = $data->hull('hero-merchant') ?? throw new \LogicException();
        $this->coaster = $data->hull('lateen-coaster') ?? throw new \LogicException();
    }

    public function testCapsuleClearanceUsesLengthBeamAndHeading(): void
    {
        $a = new Pose(0, 0, 0, 0);
        foreach ([[8, 0, 0, 0], [0, 30, M_PI, 0], [0, 19, M_PI / 2, 0], [8.5, 15, 0, 0.5], [6, 0, 0, -2]] as [$x, $z, $h, $gap]) {
            $b = new Pose($x, $z, $h, 0);
            self::assertEqualsWithDelta($gap, ShipContact::clearance($a, $this->brig, $b, $this->brig), 1e-8);
            self::assertEqualsWithDelta($gap, ShipContact::clearance($b, $this->brig, $a, $this->brig), 1e-8);
        }
        self::assertEqualsWithDelta(0, ShipContact::clearance($a, $this->brig, new Pose(0, 23, 0, 0), $this->coaster), 1e-8);
    }

    public function testFastClosingHullsStopAtFirstContactBetweenCoastSamples(): void
    {
        $path = $this->straight(0, 0, 0, 7.9);
        $other = $this->straight(0, 100, M_PI, 7.9);
        $stop = ShipContact::clip($path, $this->coaster, $this->coaster, $other, $other->endMs);
        self::assertSame('contact', $stop->end);
        self::assertSame($stop->endMs, self::T + Trajectory::durationMs($stop->legs));
        $end = $stop->evaluate($stop->endMs);
        $gap = $other->evaluate($stop->endMs)->z - $end->z;
        self::assertGreaterThanOrEqual(16, $gap);
        self::assertLessThan(16.5, $gap);
        self::assertSame(0.0, $end->v);
        self::assertEquals($end, $stop->evaluate($stop->endMs + 5000));
        self::assertSame('open', $other->end);
        self::assertSame($path, ShipContact::clip($path, $this->coaster, $this->coaster, $other->evaluate(...), self::T + 500));
    }

    public function testClippingATurnKeepsItsYawAndStopsBeforeAPlannedArrival(): void
    {
        $turn = new Leg(10000, 0.17, 5, 1, 1.35);
        $path = new PlannedPath(self::T, new Pose(0, 0, 0, 5), [$turn, new Leg(8000, 0, 5, 1, 4.3)], self::T + 18000, 'arrived');
        $midTurn = $path->evaluate(self::T + 7000);
        $other = $this->straight($midTurn->x, $midTurn->z, $midTurn->h, 0);
        $stop = ShipContact::clip($path, $this->brig, $this->coaster, $other, $other->endMs);
        self::assertSame('contact', $stop->end);
        self::assertCount(1, $stop->legs);
        self::assertSame($turn->w, $stop->legs[0]->w);
        self::assertGreaterThan(self::T, $stop->endMs);
        self::assertLessThan(self::T + 7000, $stop->endMs);
        $gap = ShipContact::clearance($stop->evaluate($stop->endMs), $this->brig, $midTurn, $this->coaster);
        self::assertGreaterThanOrEqual(0.15, $gap);
        self::assertLessThan(0.17, $gap);
    }

    public function testBeamCrossingAndNearMissAndEarliestStopWin(): void
    {
        $path = $this->straight(0, 0, 0, 5);
        $across = $this->straight(-86, 86, M_PI / 2, 5);
        $stopped = ShipContact::clip($path, $this->brig, $this->brig, $across, $path->endMs);
        self::assertSame('contact', $stopped->end);
        self::assertLessThan(self::T + 4000, $stopped->endMs);
        $behind = static fn (): Pose => new Pose(0, 180, 0, 0);
        self::assertSame($stopped, ShipContact::clip($stopped, $this->brig, $this->brig, $behind, $path->endMs));
        $beside = static fn (): Pose => new Pose(8.5, 80, 0, 0);
        self::assertSame($path, ShipContact::clip($path, $this->brig, $this->brig, $beside, $path->endMs));
        $parallel = $this->straight(8.5, 20, 0, 5);
        self::assertSame($path, ShipContact::clip($path, $this->brig, $this->brig, $parallel, $path->endMs));
    }

    public function testSharedSpawnRecoveryAndAHitFromAsternCannotPinTheVictim(): void
    {
        $path = $this->straight(0, 0, 0, 2);
        foreach ([0, 15, 30.1, -31] as $z) {
            $other = static fn (): Pose => new Pose(0, $z, 0, 0);
            self::assertSame($path, ShipContact::clip($path, $this->brig, $this->brig, $other, $path->endMs));
        }
        $astern = $this->straight(0, -100, 0, 7);
        self::assertSame($path, ShipContact::clip($path, $this->brig, $this->brig, $astern->evaluate(...), $path->endMs));
        $rest = $this->straight(0, 0, 0, 0);
        self::assertSame($rest, ShipContact::clip($rest, $this->brig, $this->brig, $astern->evaluate(...), $rest->endMs));
    }

    public function testMerchantComingTowardsUsGivesWayButCannotDodgeAnOvertakeOrLateTurn(): void
    {
        $path = $this->straight(0, 0, 0, 5);
        $coming = $this->straight(0, 300, M_PI, 1);
        $late = $this->straight(0, 45, M_PI, 1);
        $ahead = $this->straight(0, 180, 0, 1);
        self::assertSame($path, ShipContact::clip($path, $this->brig, $this->brig, $coming->evaluate(...), $path->endMs, true));
        foreach ([$late, $ahead] as $other) {
            self::assertSame('contact', ShipContact::clip($path, $this->brig, $this->brig, $other->evaluate(...), $path->endMs, true)->end);
        }
    }

    private function straight(float $x, float $z, float $h, float $v): PlannedPath
    {
        return new PlannedPath(self::T, new Pose($x, $z, $h, $v), [new Leg(30000, 0, $v, 1, 4.3)], self::T + 30000, 'open');
    }
}
