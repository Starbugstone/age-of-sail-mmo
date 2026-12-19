<?php

declare(strict_types=1);

namespace App\Tests\Unit\Movement;

use App\Movement\FleetWeather;
use App\Movement\PassageClock;
use PHPUnit\Framework\TestCase;

final class PassageClockTest extends TestCase
{
    public function testWeatherUsesWindFromRelativeToCourseAndReefsInHeavySeas(): void
    {
        self::assertSame(55, FleetWeather::pace('breeze', 355, 9, 5));
        self::assertSame(120, FleetWeather::pace('breeze', 175, 9, 5));
        self::assertSame(110, FleetWeather::pace('breeze', 95, 9, 5));
        self::assertSame(40, FleetWeather::pace('calm', null, 0, 5));
        self::assertSame(78, FleetWeather::pace('rough', 175, 12, 5));
        self::assertSame(60, FleetWeather::pace('rough', 175, 12, 5, true));
        self::assertSame(0, FleetWeather::pace('storm', 175, 16, 5));
    }

    public function testFirstCrossingSurvivesAStopAndStaleForecastKeepsAccumulatedDistance(): void
    {
        $clock = new PassageClock([1000, 2000, 3000, 4000], [
            pack('JC', 1000, 120), pack('JC', 2200, 0), pack('JC', 2200, 0), pack('JC', 2200, 55),
        ]);
        self::assertSame(2000, $clock->crossing(2200));
        self::assertSame(4002, $clock->crossing(2201));
        foreach ([999, 1000, 1005, 2199, 2200, 2201, 2600, 8000000] as $mark) {
            $at = $clock->crossing($mark);
            self::assertLessThan($mark, $clock->at($at - 1));
            self::assertGreaterThanOrEqual($mark, $clock->at($at));
        }
        self::assertSame(2200 + 3960000 + 500, $clock->at(4000 + PassageClock::VALID_MS + 500));
    }
}
