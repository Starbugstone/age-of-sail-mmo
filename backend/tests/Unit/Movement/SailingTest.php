<?php

declare(strict_types=1);

namespace App\Tests\Unit\Movement;

use App\Movement\Hull;
use App\Movement\Sailing;
use App\Movement\Voyage;
use PHPUnit\Framework\TestCase;

final class SailingTest extends TestCase
{
    private Hull $brig;
    private Hull $coaster;
    private Voyage $voyage;

    protected function setUp(): void
    {
        $data = MovementFixtures::data();
        $this->brig = $data->hull('hero-merchant') ?? throw new \LogicException('hero-merchant missing');
        $this->coaster = $data->hull('lateen-coaster') ?? throw new \LogicException('lateen-coaster missing');
        $this->voyage = $data->voyage();
    }

    /** Expected values worked out from the passageTarget formula in model.ts. */
    public function testPassageTargetMatchesHandComputedValues(): void
    {
        $kn = 1852 / 3600;
        $beam = Sailing::polarFactor($this->brig, deg2rad(90));
        self::assertEqualsWithDelta(0.65, $beam, 1e-12);
        // 13 kn = 6.687778 m/s sails as 4 + 0.84 × 6.687778 = 9.617733 m/s; no gale, breeze factor 1, empty: 0.65 × 9.617733.
        self::assertEqualsWithDelta(6.251526666666667, Sailing::passageTarget($this->brig, $this->voyage, 0, 13 * $kn, 'breeze', 'full', $beam), 1e-12);
        // 29 kn storm, broad reach 0.75 (sailing wind 16.53 m/s, capped at hull speed): gale = smoothWeight(0.29189) = 0.20586, full sails lose 48 % of it, storm factor 0.71.
        $broad = Sailing::polarFactor($this->brig, deg2rad(120));
        self::assertEqualsWithDelta(4.094994603188612, Sailing::passageTarget($this->brig, $this->voyage, 0, 29 * $kn, 'storm', 'full', $broad), 1e-12);
        // Half laden coaster, reefed (0.6), 15 kn (sails as 10.482 m/s) rough (0.89), 60° (0.56): mass ratio 1.386364^0.22 divides.
        $close = Sailing::polarFactor($this->coaster, deg2rad(60));
        self::assertEqualsWithDelta(2.917161441641759, Sailing::passageTarget($this->coaster, $this->voyage, 0.5, 15 * $kn, 'rough', 'reefed', $close), 1e-12);
        // 77.5° interpolates halfway between 65° (0.41) and 90° (0.65).
        $mid = Sailing::polarFactor($this->brig, deg2rad(77.5));
        self::assertEqualsWithDelta(0.53, $mid, 1e-12);
        self::assertEqualsWithDelta(5.097398666666667, Sailing::passageTarget($this->brig, $this->voyage, 0, 13 * $kn, 'breeze', 'full', $mid), 1e-12);
        // Furled canvas and the no-go sector give no drive. Strong wind is capped at hull speed.
        self::assertSame(0.0, Sailing::passageTarget($this->brig, $this->voyage, 0, 13 * $kn, 'breeze', 'furled', $beam));
        self::assertSame(0.0, Sailing::polarFactor($this->brig, deg2rad(30)));
        self::assertEqualsWithDelta(6.4, Sailing::passageTarget($this->brig, $this->voyage, 0, 11.9, 'calm', 'full', 1.0), 1e-12);
    }

    /** Same values as the sailing wind tests in model.test.ts. */
    public function testSailingWindLiftsLightAirAndFadesOutAtFullWind(): void
    {
        self::assertSame(4.0, Sailing::sailingWindMs($this->voyage, 0));
        self::assertSame(4.0, Sailing::sailingWindMs($this->voyage, -3));
        self::assertEqualsWithDelta(25.0, Sailing::sailingWindMs($this->voyage, 25), 1e-12);
        self::assertSame(30.0, Sailing::sailingWindMs($this->voyage, 30));
        self::assertEqualsWithDelta(9.617733333333334, Sailing::sailingWindMs($this->voyage, 13 * 1852 / 3600), 1e-12);
        // A flat calm still drives a beam reach, but never the no-go sector.
        self::assertEqualsWithDelta(0.65 * 4, Sailing::passageTarget($this->brig, $this->voyage, 0, 0, 'calm', 'full', 0.65), 1e-12);
        self::assertSame(0.0, Sailing::passageTarget($this->brig, $this->voyage, 0, 0, 'calm', 'full', 0.0));
    }

    public function testResponseInertiaYawAndTravelScale(): void
    {
        $ratio = Sailing::massRatio($this->brig, 1.0);
        self::assertEqualsWithDelta(1.75, $ratio, 1e-12);
        $inertia = Sailing::inertia($ratio);
        self::assertEqualsWithDelta(1.4875, $inertia, 1e-12);
        self::assertEqualsWithDelta(4.4 * 1.4875, Sailing::responseTimeSec($this->brig, $this->voyage, $inertia, 'full', false), 1e-12);
        self::assertEqualsWithDelta(13 * 1.4875, Sailing::responseTimeSec($this->brig, $this->voyage, $inertia, 'full', true), 1e-12);
        self::assertEqualsWithDelta(13 * 0.4 * 1.4875, Sailing::responseTimeSec($this->brig, $this->voyage, $inertia, 'furled', true), 1e-12);
        self::assertEqualsWithDelta(0.28 / 1.27, Sailing::cruisingYawRate($this->brig, 1.0), 1e-12);
        self::assertSame(4.3, Sailing::travelScale($this->voyage, 0.28, 0.28, 1.0));
        self::assertSame(4.3, Sailing::travelScale($this->voyage, 0.0, 0.28, 0.0));
        self::assertEqualsWithDelta(1.35, Sailing::travelScale($this->voyage, -0.28, 0.28, 0.0), 1e-12);
        self::assertEqualsWithDelta(4.3 - 0.5 * (4.3 - 1.35), Sailing::travelScale($this->voyage, 0.14, 0.28, 0.0), 1e-12);
    }

    public function testAngleHelpers(): void
    {
        self::assertEqualsWithDelta(-0.2, Sailing::angleDelta(0.1, 2 * M_PI - 0.1), 1e-12);
        self::assertEqualsWithDelta(M_PI, Sailing::angleDelta(0, M_PI), 1e-12);
        self::assertEqualsWithDelta(2 * M_PI - 0.5, Sailing::wrap(-0.5), 1e-12);
        self::assertEqualsWithDelta(0.25, Sailing::wrap(4 * M_PI + 0.25), 1e-12);
        self::assertEqualsWithDelta(M_PI / 2, Sailing::trueWindAngle(0, 3 * M_PI / 2), 1e-12);
        self::assertSame(0.5, Sailing::smoothWeight(0.5));
        self::assertSame(1.0, Sailing::smoothWeight(3));
    }
}
