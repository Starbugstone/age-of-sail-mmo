<?php

declare(strict_types=1);

namespace App\Tests\Unit\Market;

use App\Market\FishingBoats;
use App\Market\FoodStores;
use App\Market\MarketRules;
use App\Movement\MovementData;
use PHPUnit\Framework\TestCase;

final class FoodStoresTest extends TestCase
{
    private const DIR = __DIR__.'/../../../../shared/data';

    public function testRationsRedistributeAndSalesCannotBePumpedByRemovingSubstitutes(): void
    {
        $rules = new MarketRules(self::DIR);
        $line = ['target' => 100, 'value' => 175, 'swing' => 45, 'flow' => 0, 'substituteBp' => 0];
        $lines = ['fresh-fish' => [...$line, 'target' => 1], 'grain' => $line];
        self::assertSame(['fresh-fish' => 0, 'grain' => 11], FoodStores::consume(['fresh-fish' => 1, 'grain' => 20], $lines, 10));
        self::assertSame(['fresh-fish' => 0, 'grain' => 0], FoodStores::consume(['fresh-fish' => 1, 'grain' => 2], $lines, 10));
        $full = [...$line, 'substituteBp' => 10000];
        for ($n = 1; $n <= 50; ++$n) {
            $sale = $rules->quote($line, 0, false, $n);
            self::assertLessThan($rules->quote($full, $n, true, $n), $sale);
            for ($cut = 1; $cut < $n; ++$cut) {
                self::assertLessThanOrEqual($sale, $rules->quote($line, 0, false, $cut) + $rules->quote($line, $cut, false, $n - $cut));
            }
        }
    }

    public function testOnlyReturnCreditsFishAndResidentsStillEatWithZeroRecovery(): void
    {
        $rules = new MarketRules(self::DIR);
        $start = 998496;
        $port = 'gn-3164603';
        $row = ['units' => 0, 'tick' => $start, 'reserve_units' => 100, 'recovery_units' => 0];
        $rows = array_fill_keys(FoodStores::IDS, $row);
        $rows['grain']['units'] = 8;
        self::assertSame(['fresh-fish' => 0, 'grain' => 5, 'salted-fish' => 0], $rules->food($port, 1, $start + 1, $rows));
        self::assertSame([0, 0, 0], array_values($rules->food($port, 1, $start + 4, $rows)));
        self::assertSame([4, 0, 0], array_values($rules->food($port, 1, $start + 5, $rows)));
        self::assertSame([1, 0, 0], array_values($rules->food($port, 1, $start + 6, $rows)));
        self::assertSame([0, 0, 0], array_values($rules->food($port, 1, $start + 7, $rows)));
    }

    public function testLightWindReservesTheNextSlotAndLandsOnceAtTheFirstBellAfterReturn(): void
    {
        $boats = new FishingBoats(self::DIR, new MovementData(self::DIR));
        $port = 'gn-3164603';
        $slot = 998501;
        $slow = static fn (int $at): int => 65;
        $trip = $boats->trip($port, $slot, $slow);
        self::assertNotNull($trip);
        self::assertSame($boats->trip($port, $slot, null)['departure'] ?? null, $trip['departure']);
        self::assertGreaterThan($slot * 1800000, $trip['return']);
        self::assertNull($boats->trip($port, $slot + 6, $slow));
        $bell = (int) ceil($trip['return'] / 1800000);
        for ($tick = $slot; $tick <= $slot + 6; ++$tick) {
            self::assertSame($bell === $tick ? $trip['units'] : 0, $boats->landing($port, $tick, $tick * 1800000, $slow));
        }
    }

    public function testStormCancelsOneFishingTripAcrossACheckpoint(): void
    {
        $rules = new MarketRules(self::DIR);
        $start = 998496;
        $rows = array_fill_keys(FoodStores::IDS, ['units' => 0, 'tick' => $start, 'reserve_units' => 100, 'recovery_units' => 0]);
        $storm = static fn (int $at): int => $at < $rules->tickStartMs($start + 5) ? 0 : 100;
        // Only the next fair-weather trip lands at tick 11.
        foreach ([5, 6, 10, 11, 12] as $offset) {
            $tick = $start + $offset;
            $stocks = $rules->food('gn-3164603', 1, $tick, $rows, $storm);
            self::assertSame(match ($offset) {
                11 => 4, 12 => 1, default => 0,
            }, $stocks['fresh-fish']);
            foreach ($stocks as $good => $units) {
                $rows[$good]['units'] = $units;
                $rows[$good]['tick'] = $tick;
            }
        }
    }

    public function testRegionalInterruptionAgreesBetweenLookupsAndDoesNotStackWithLocalDelays(): void
    {
        $events = (new MarketRules(self::DIR))->events();
        foreach (['gn-2525792', 'gn-2523187'] as $port) {
            self::assertSame([[998852, 999058]], $events->foodDelays($port, 4, 998852, 999058));
            $span = $events->foodDelays($port, 4, 998496, 1003296);
            $previous = 0;
            foreach ($span as [$start, $end]) {
                self::assertGreaterThanOrEqual(72, $start - $previous);
                self::assertSame([[$start, $end]], $events->foodDelays($port, 4, $end - 1, $end));
                $previous = $end;
            }
        }
    }

    public function testLateCartsDepleteRealStocksThenRecoverWithOrWithoutACheckpoint(): void
    {
        $rules = new MarketRules(self::DIR);
        $port = 'gn-2504581';
        $events = $rules->events();
        $c = json_decode((string) file_get_contents(self::DIR.'/economy/market-events.json'), true, flags: JSON_THROW_ON_ERROR)['foodDelays'];
        self::assertGreaterThanOrEqual(72, $c['windowTicks'] - $c['startWithinTicks'] - $c['maxTicks'] - $c['extensionTicks'], 'Recovery and warm-up fit between disruptions.');
        self::assertSame([[998557, 998634]], $events->foodDelays($port, 3, 998557, 998634));
        self::assertSame([], $events->foodDelays($port, 3, 998634, 998635));
        self::assertSame([], $events->foodDelays('gn-3164603', 1, 998496, 1003296));
        self::assertSame([], (new MarketRules(self::DIR, null, false))->events()->foodDelays($port, 3, 998496, 1003296));
        self::assertNotSame($events->foodDelays($port, 3, 998496, 1003296), (new MarketRules(self::DIR, 81))->events()->foodDelays($port, 3, 998496, 1003296));

        $rows = [];
        foreach ([998557 => [78, 74], 998600 => [35, 31], 998630 => [11, 10], 998634 => [9, 8], 998640 => [10, 9], 998660 => [63, 62], 998666 => [78, 74]] as $tick => $expected) {
            $food = $rules->food($port, 3, $tick, $rows);
            self::assertSame($expected, array_values($food));
            self::assertSame($food, $rules->food($port, 3, $tick, []));
            $rows = array_map(static fn (int $units) => ['units' => $units, 'tick' => $tick], $food);
        }
        // A delivery of grain covers the rest of the interruption. The same town without it
        // has just eight sacks when the carts return.
        $rows = ['fresh-fish' => ['units' => 11, 'tick' => 998630], 'grain' => ['units' => 26, 'tick' => 998630]];
        self::assertGreaterThan(18, $rules->food($port, 3, 998634, $rows)['grain']);
        $rows['grain']['recovery_units'] = 10;
        self::assertGreaterThan(26, $rules->food($port, 3, 998631, $rows)['grain']);
        self::assertSame(269, $rules->food('gn-146214', 2, 998848, [])['fresh-fish']);
    }

    public function testPinnedLandingsBalancesAndSaleCurve(): void
    {
        $rules = new MarketRules(self::DIR);
        $boats = new FishingBoats(self::DIR, new MovementData(self::DIR));
        $read = static fn (string $file): array => json_decode((string) file_get_contents(self::DIR.'/'.$file.'.json'), true, flags: \JSON_THROW_ON_ERROR);
        $data = $read('economy/food-parity');
        $routes = $read('world/mediterranean/fishing-boats');
        $towns = array_column($read('world/mediterranean/atlas')['towns'], 'rank', 'id');
        foreach ($data['crates'] as $day => $expected) {
            $totals = [];
            $start = $data['first'] + $day * 48;
            foreach ($routes as $id => $boat) {
                $kind = explode('-', str_replace(':', '-', $boat['ground']))[0];
                for ($t = $start; $t < $start + 48; ++$t) {
                    $totals[$kind] = ($totals[$kind] ?? 0) + $boats->landing($id, $t, $rules->tickStartMs($t));
                }
            }
            self::assertSame($expected, $totals);
        }
        foreach ($data['stores'] as $port => $samples) {
            $rows = array_map(static fn () => ['units' => 0, 'tick' => $data['first']], $samples[0]);
            foreach ($samples as $offset => $expected) {
                $tick = $data['first'] + $offset;
                self::assertSame($expected, $rules->food($port, $towns[$port], $tick, $rows));
                $rows = array_map(static fn (int $u) => ['units' => $u, 'tick' => $tick], $expected);
            }
        }
        foreach ($data['sales'] as [$units, $total, $next]) {
            self::assertSame($total, $rules->quote($data['line'], 0, false, $units));
            self::assertSame($next, $rules->unit($data['line'], $units, false));
        }
    }
}
