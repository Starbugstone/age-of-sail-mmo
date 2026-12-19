<?php

declare(strict_types=1);

namespace App\Tests\Unit\Market;

use App\Market\MerchantSupply;
use PHPUnit\Framework\TestCase;

/**
 * The pure rule (docs/economy.md#merchant-supply). The browser's copy and the stream building are
 * pinned against the timetable in Functional\MerchantStockTest.
 */
final class MerchantSupplyTest extends TestCase
{
    private const HOUR = 3600000;

    public function testWeatherShiftsTheWholeFreightCurveEvenAfterTheShipLeavesService(): void
    {
        $h = self::HOUR;
        $arrival = [[1, 1, 0, 100 * $h, 1, 99 * $h, 101 * $h, 0]];
        $departure = [[1, 1, 0, 100 * $h, -1, 99 * $h, 101 * $h, 0]];
        $storm = static fn (int $at): int => $at === 100 * $h ? 3 * $h : 0;
        foreach ([101 => 0, 103 => 0, 104 => 10, 105 => 20, 106 => 10, 107 => 0] as $hour => $amount) {
            self::assertSame($amount, MerchantSupply::units($arrival, 1, $hour * $h, $h, [[1 => 20]], 2 * $h, 4 * $h, 100, $storm));
        }
        self::assertSame(-20, MerchantSupply::units($departure, 1, 102 * $h, $h, [[1 => 20]], 2 * $h, 4 * $h, 100, $storm));
    }

    public function testLotsAreTwoPercentOfTheLineAndAtLeastOneUnit(): void
    {
        self::assertSame([1, 1, 2, 12, 200], [MerchantSupply::lot(2, 2), MerchantSupply::lot(20, 2), MerchantSupply::lot(80, 2), MerchantSupply::lot(600, 2), MerchantSupply::lot(10000, 2)]);
    }

    public function testCallsInsideTheWindowLessTheirExpectedValue(): void
    {
        // One ship calling every hour (cycle 1 h) at whole hours: one departure stream.
        $departures = [[7, 0, 0, self::HOUR, -1, 0, \PHP_INT_MAX, 3]];
        $lot = 4;
        $window = 3 * self::HOUR;
        $now = 1000 * self::HOUR + 1;
        // Calls at hours 998, 999 and 1000 are inside (997 h + 1 ms, 1000 h + 1 ms]; the expected value
        // is three calls of lot / 2 = 6 units. Each lot is fixed by the ship, the kind and the call.
        $lots = 0;
        foreach ([998, 999, 1000] as $k) {
            $one = MerchantSupply::units($departures, $lot, $k * self::HOUR, 1);
            // A one-millisecond window holds exactly the call at its end; its expected value rounds to 0.
            self::assertLessThanOrEqual(0, $one);
            self::assertGreaterThanOrEqual(-$lot, $one);
            $lots += -$one;
        }
        self::assertSame(-$lots + 6, MerchantSupply::units($departures, $lot, $now, $window));
        // An arrival stream is the mirror image.
        $arrivals = [[7, 0, 0, self::HOUR, 1, 0, \PHP_INT_MAX, 3]];
        self::assertSame($lots - 6, MerchantSupply::units($arrivals, $lot, $now, $window));
    }

    public function testAnAssignmentCountsOnlyWhileItRuns(): void
    {
        $now = 1000 * self::HOUR + 1;
        $always = [[7, 1, 0, self::HOUR, 1, 0, \PHP_INT_MAX, 3]];
        $ended = [[7, 1, 0, self::HOUR, 1, 0, 999 * self::HOUR - 1, 3]];
        $later = [[7, 1, 0, self::HOUR, 1, 1001 * self::HOUR, \PHP_INT_MAX, 3]];
        self::assertSame(0, MerchantSupply::units($later, 6, $now, 3 * self::HOUR));
        // Ended before the call at 999 h: only the call at 998 h counts, against two hours of expected value.
        self::assertSame(MerchantSupply::units($always, 6, 998 * self::HOUR, 1) - 6, MerchantSupply::units($ended, 6, $now, 3 * self::HOUR));
    }

    public function testDeterministicAndBoundedWithNoStepAtTheHalfHour(): void
    {
        $streams = [];
        for ($ship = 1; $ship <= 32; ++$ship) {
            // Phases spread like the timetable's: not on whole seconds, so no call lands on a half-hour.
            $streams[] = [$ship, 0, $ship * 2750003 + 17, 88000017, -1, 0, \PHP_INT_MAX, 5];
            $streams[] = [$ship, 1, $ship * 2750003 + 25017, 88000017, 1, 0, \PHP_INT_MAX, 5];
        }
        $start = 1797336000000;
        $steps = 0;
        for ($tick = 0; $tick < 96; ++$tick) {
            $at = $start + $tick * 1800000;
            $m = MerchantSupply::units($streams, 12, $at, 3 * self::HOUR);
            self::assertSame($m, MerchantSupply::units($streams, 12, $at, 3 * self::HOUR));
            // At most every call of the window, each at most one lot.
            self::assertLessThanOrEqual(64 * 12, abs($m));
            if ($m !== MerchantSupply::units($streams, 12, $at - 1, 3 * self::HOUR)) {
                ++$steps;
            }
        }
        // Nothing resets on the half-hour: the value moves only where a call lands or leaves the window.
        self::assertSame(0, $steps);
    }
}
