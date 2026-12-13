<?php

declare(strict_types=1);

namespace App\Tests\Unit\Captain;

use App\Captain\BerthClaim;
use App\Captain\BerthRule;
use App\Economy\Effects;
use App\Economy\Rejection;
use App\Tests\Captains;
use PHPUnit\Framework\TestCase;

final class BerthRuleTest extends TestCase
{
    private const T0 = 1_796_652_000_000;

    public function testMinimumPassageIsTheStraightLineAtTheSpeedCap(): void
    {
        $c = Captains::catalog();
        // Harbours 2329.2 m apart, minus two 120 m dock radii, at 42 m/s.
        $expected = (int) ceil((hypot(2028 - 125, -1395 + 52) - 240) / 42 * 1000);
        self::assertSame($expected, BerthRule::minPassageMs('velastra', 'torre-grigia', $c));
        self::assertSame(49743, $expected);
        self::assertSame($expected, BerthRule::minPassageMs('torre-grigia', 'velastra', $c), 'Symmetric.');
        // From the spawn the origin radius is 0.
        self::assertSame((int) ceil((hypot(125, -52 + 1470) - 120) / 42 * 1000), BerthRule::minPassageMs(BerthClaim::SPAWN, 'velastra', $c));
        self::assertSame(0, BerthRule::minPassageMs('velastra', 'velastra', $c));
    }

    public function testTooEarlyIsRefusedWithTheWaitAndExactlyOnTimeIsAccepted(): void
    {
        $c = Captains::catalog();
        $min = BerthRule::minPassageMs('velastra', 'torre-grigia', $c);
        $atSea = new BerthClaim(null, 'velastra', self::T0, 2);

        $early = BerthRule::dock($atSea, 'torre-grigia', $c, self::T0 + $min - 1);
        self::assertInstanceOf(Rejection::class, $early);
        self::assertSame('passage_too_short', $early->code);
        self::assertSame(409, $early->status);
        self::assertSame(1, $early->details['retryAfterMs']);

        $onTime = BerthRule::dock($atSea, 'torre-grigia', $c, self::T0 + $min);
        self::assertInstanceOf(Effects::class, $onTime);
        self::assertEquals(new BerthClaim('torre-grigia', 'velastra', self::T0, 2), $onTime->berth);
    }

    public function testSamePortAndNoOps(): void
    {
        $c = Captains::catalog();
        $justLeft = new BerthClaim(null, 'velastra', self::T0);
        $back = BerthRule::dock($justLeft, 'velastra', $c, self::T0 + 1);
        self::assertInstanceOf(Effects::class, $back, 'Re-docking at the port just left is immediate.');
        self::assertSame('velastra', $back->berth?->dockedAt);

        $docked = new BerthClaim('velastra', 'spawn', self::T0);
        $again = BerthRule::dock($docked, 'velastra', $c, self::T0 + 1);
        self::assertInstanceOf(Effects::class, $again);
        self::assertTrue($again->isEmpty(), 'Docking where already docked changes nothing.');
        self::assertTrue(BerthRule::undock($justLeft, self::T0 + 5)->isEmpty(), 'Undocking at sea changes nothing.');

        $elsewhere = BerthRule::dock($docked, 'torre-grigia', $c, self::T0 + 10_000_000);
        self::assertInstanceOf(Rejection::class, $elsewhere);
        self::assertSame('already_docked_elsewhere', $elsewhere->code);

        $unknown = BerthRule::dock($justLeft, 'atlantis', $c, self::T0);
        self::assertInstanceOf(Rejection::class, $unknown);
        self::assertSame(422, $unknown->status);
    }

    public function testUndockStartsANewLegFromThatHarbour(): void
    {
        $docked = new BerthClaim('torre-grigia', 'velastra', self::T0, 3);
        self::assertEquals(new BerthClaim(null, 'torre-grigia', self::T0 + 500, 0), BerthRule::undock($docked, self::T0 + 500)->berth);
    }
}
