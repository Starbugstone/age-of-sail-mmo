<?php

declare(strict_types=1);

namespace App\Tests\Unit\Weather;

use App\Weather\Beaufort;
use App\Weather\InvalidObservation;
use App\Weather\SeaState;
use App\Weather\SpeedUnit;
use App\Weather\WeatherRules;
use App\Weather\WindObservation;
use PHPUnit\Framework\Attributes\DataProvider;
use PHPUnit\Framework\TestCase;

/** The regional weather fixtures of docs/roadmap.md (M2) and docs/architecture.md. */
final class WindObservationTest extends TestCase
{
    private const CAP = 25.0;

    public function testApiWindFrom240At18KnotsIsBeaufort5Breeze(): void
    {
        $wind = WindObservation::normalise(240.0, 18.0, SpeedUnit::Knots, null, self::CAP);

        self::assertSame(4.1887902047863905, $wind->fromRad(), 'Same radians as the wind-physics.md#12 example.');
        self::assertEqualsWithDelta(9.26, $wind->speedMs, 1e-9);
        self::assertSame(5, $wind->beaufort());
        self::assertSame(SeaState::Breeze, self::rules()->seaStateFor($wind->speedMs));
        self::assertNull($wind->gustMs);
    }

    public function testTheSameWindInOtherUnitsGivesTheSameSpeed(): void
    {
        foreach ([[33.336, SpeedUnit::KilometresPerHour], [9.26, SpeedUnit::MetresPerSecond], [9.26 / 0.44704, SpeedUnit::MilesPerHour]] as [$value, $unit]) {
            self::assertEqualsWithDelta(9.26, WindObservation::normalise(240.0, $value, $unit, null, self::CAP)->speedMs, 1e-9, $unit->value);
        }
    }

    public function testAShiftFrom359To1DegreesTurnsTwoDegreesClockwiseThroughNorth(): void
    {
        $before = WindObservation::normalise(359.0, 10.0, SpeedUnit::Knots, null, self::CAP)->fromRad();
        $after = WindObservation::normalise(1.0, 10.0, SpeedUnit::Knots, null, self::CAP)->fromRad();
        self::assertNotNull($before);
        self::assertNotNull($after);

        self::assertGreaterThanOrEqual(0.0, $after);
        self::assertLessThan(2 * \M_PI, $before);
        // angleDelta() of contracts/math.ts: wrap(b - a) into (-π, π].
        $delta = fmod($after - $before + 2 * \M_PI, 2 * \M_PI);
        $delta = $delta > \M_PI ? $delta - 2 * \M_PI : $delta;
        self::assertEqualsWithDelta(deg2rad(2.0), $delta, 1e-12);
    }

    public function testA360DegreeBearingIsNorth(): void
    {
        self::assertSame(0.0, WindObservation::normalise(360.0, 5.0, SpeedUnit::MetresPerSecond, null, self::CAP)->fromRad());
    }

    public function testCalmWithoutABearingIsAccepted(): void
    {
        $wind = WindObservation::normalise(null, 0.0, SpeedUnit::Knots, null, self::CAP);

        self::assertNull($wind->fromRad());
        self::assertSame(0.0, $wind->speedMs);
        self::assertSame(0, $wind->beaufort());
        self::assertSame(SeaState::Calm, self::rules()->seaStateFor($wind->speedMs));
    }

    public function testAGustAboveTheSustainedSpeedIsKeptSeparately(): void
    {
        $wind = WindObservation::normalise(240.0, 18.0, SpeedUnit::Knots, 27.0, self::CAP);

        self::assertEqualsWithDelta(9.26, $wind->speedMs, 1e-9, 'The gust does not change the sustained speed.');
        self::assertEqualsWithDelta(13.89, $wind->gustMs ?? 0.0, 1e-9);
        self::assertSame(5, $wind->beaufort());
    }

    public function testAGustNotAboveTheSustainedSpeedIsDropped(): void
    {
        self::assertNull(WindObservation::normalise(240.0, 18.0, SpeedUnit::Knots, 18.0, self::CAP)->gustMs);
    }

    public function testGameplayWindIsCappedAndTheGustIsNot(): void
    {
        $wind = WindObservation::normalise(200.0, 40.0, SpeedUnit::MetresPerSecond, 48.0, self::CAP);

        self::assertSame(self::CAP, $wind->speedMs);
        self::assertTrue($wind->capped);
        self::assertSame(48.0, $wind->gustMs);
    }

    /** @return iterable<string, array{float|null, float|null, float|null, string}> */
    public static function invalid(): iterable
    {
        yield 'missing speed' => [240.0, null, null, 'missing_speed'];
        yield 'missing speed and bearing' => [null, null, null, 'missing_speed'];
        yield 'nonzero wind without bearing' => [null, 4.0, null, 'missing_bearing'];
        yield 'negative speed' => [240.0, -0.1, null, 'invalid_speed'];
        yield 'NaN speed' => [240.0, \NAN, null, 'invalid_speed'];
        yield 'infinite speed' => [240.0, \INF, null, 'invalid_speed'];
        yield 'negative bearing' => [-1.0, 4.0, null, 'invalid_bearing'];
        yield 'bearing above 360' => [361.0, 4.0, null, 'invalid_bearing'];
        yield 'NaN bearing' => [\NAN, 4.0, null, 'invalid_bearing'];
        yield 'negative gust' => [240.0, 4.0, -1.0, 'invalid_gust'];
    }

    #[DataProvider('invalid')]
    public function testInvalidValuesAreRefused(?float $fromDeg, ?float $speed, ?float $gust, string $reason): void
    {
        try {
            WindObservation::normalise($fromDeg, $speed, SpeedUnit::Knots, $gust, self::CAP);
            self::fail('Expected '.$reason);
        } catch (InvalidObservation $e) {
            self::assertSame($reason, $e->reason);
        }
    }

    public function testBeaufortMatchesTheBrowserLimits(): void
    {
        $cases = [[0.0, 0], [0.49, 0], [0.5, 1], [5.49, 3], [5.5, 4], [9.26, 5], [10.79, 5], [10.8, 6], [13.9, 7], [17.2, 8], [32.69, 11], [32.7, 12], [60.0, 12]];
        foreach ($cases as [$ms, $force]) {
            self::assertSame($force, Beaufort::force($ms), (string) $ms);
        }
    }

    public function testSeaStateThresholds(): void
    {
        $rules = self::rules();
        self::assertSame(SeaState::Calm, $rules->seaStateFor(5.49));
        self::assertSame(SeaState::Breeze, $rules->seaStateFor(5.5));
        self::assertSame(SeaState::Rough, $rules->seaStateFor(10.8));
        self::assertSame(SeaState::Storm, $rules->seaStateFor(13.9));
    }

    public function testFallbackPresetIsANorthWesterlyBreeze(): void
    {
        $wind = self::rules()->fallbackWind();

        self::assertSame(315.0, $wind->fromDeg);
        self::assertEqualsWithDelta(12 * 1852 / 3600, $wind->speedMs, 1e-12);
        self::assertSame(SeaState::Breeze, self::rules()->seaStateFor($wind->speedMs));
    }

    public function testRulesRefuseThresholdsOutOfOrder(): void
    {
        $this->expectException(\InvalidArgumentException::class);
        new WeatherRules(25, 10.8, 5.5, 13.9, 315, 6, 2);
    }

    private static function rules(): WeatherRules
    {
        return new WeatherRules(self::CAP, 5.5, 10.8, 13.9, 315, 12 * 1852 / 3600, 2);
    }
}
