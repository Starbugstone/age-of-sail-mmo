<?php

declare(strict_types=1);

use App\Market\FoodStores;
use App\Market\SupplyWeather;
use App\Movement\FleetWeather;
use App\Movement\MerchantFleet;
use App\Movement\MerchantSpacing;
use App\Movement\PassageClock;
use App\Movement\Shipping;
use App\Weather\RegionCatalogue;
use App\Weather\WeatherRegions;

// Reproducible six-hour fronts for a sensitivity trial. No provider or production data.
function trialWind(string $cell, int $at): array
{
    $seed = crc32($cell.'/'.intdiv($at, 21600000));
    $draw = $seed % 100;
    return [match (true) {
        $draw < 4 => 16.0,
        $draw < 16 => 12.0,
        $draw < 32 => 3.0,
        default => 8.0,
    }, ($seed >> 8) % 360];
}

/** Even a ship without cargo occupies water on the same lane as a carrier.
 * Both offline trials use the built-in fleet with no player assignments.
 */
function trialClocks(RegionCatalogue $chart, MerchantFleet $fleet, int $route, array $lane, array $times, int $intervalMs): array
{
    $ships = $progress = $frames = [];
    for ($slot = 0; $slot < $lane['count']; ++$slot) {
        $ship = $fleet->generated($route, $slot, $lane);
        if ('Merchants' === $ship['faction']) {
            $ships[$ship['id']] = $ship;
            $progress[$ship['id']] = $times[0];
        }
    }
    foreach ($times as $time) {
        $plans = [];
        foreach ($ships as $id => $ship) {
            $p = Shipping::pose($lane, $ship, $progress[$id]);
            [$speed, $from] = trialWind($chart->regionForScene('sea:mediterranean', $p['x'], $p['z']), $time);
            $rate = FleetWeather::pace($chart->rules->seaStateFor($speed)->value, $from, $speed, $p['heading']);
            $plans[$id] = [$progress[$id] + $ship['phase'], $rate];
        }
        foreach (MerchantSpacing::paces(2 * $lane['trip'], $intervalMs, $plans) as $id => $pace) {
            if ($ships[$id]['trades']) {
                $frames[$id][] = pack('JC', $progress[$id], $pace);
            }
            $progress[$id] += PassageClock::advance($intervalMs, $pace);
        }
    }

    return array_map(static fn (array $clock) => new PassageClock($times, $clock), $frames);
}

function weatherTrial(string $dir, MerchantFleet $fleet, array $lanes, int $start, int $end, array &$streams): Closure
{
    $chart = (new WeatherRegions($dir))->catalogue();
    $times = range($start, $end, 1800000);
    $clocks = [];
    foreach ($lanes as $route => $lane) {
        if (array_intersect(FoodStores::IDS, array_column(Shipping::stops($lane), 'goods'))) {
            $clocks += trialClocks($chart, $fleet, $route, $lane, $times, 1800000);
        }
    }
    foreach ($streams as &$market) {
        foreach ($market as $good => &$calls) {
            if (in_array($good, FoodStores::IDS, true)) {
                foreach ($calls as &$call) {
                    $call[8] = $clocks[$call[0]];
                }
            }
        }
    }

    return static function (array $town) use ($chart): Closure {
        $home = $town['approach'];
        $cell = $chart->regionForScene('sea:mediterranean', $home['x'], $home['z']);

        return static function (int $at) use ($chart, $cell): int {
            [$speed] = trialWind($cell, $at);

            return SupplyWeather::pace($chart->rules->seaStateFor($speed)->value, $speed);
        };
    };
}
