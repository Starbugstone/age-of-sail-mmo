<?php

declare(strict_types=1);

use App\Market\FoodStores;
use App\Market\SupplyWeather;
use App\Movement\FleetWeather;
use App\Movement\MerchantFleet;
use App\Movement\PassageClock;
use App\Movement\Shipping;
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

function weatherTrial(string $dir, MerchantFleet $fleet, array $lanes, int $start, int $end, array &$streams): Closure
{
    $chart = (new WeatherRegions($dir))->catalogue();
    $times = range($start, $end, 1800000);
    $clocks = [];
    foreach ($fleet->schedule($lanes, $start) as $ship) {
        $lane = $lanes[$ship['route']];
        if (!$ship['trades'] || !array_intersect(FoodStores::IDS, array_column(Shipping::stops($lane), 'goods'))) {
            continue;
        }
        $progress = $start;
        $frames = [];
        foreach ($times as $time) {
            $p = Shipping::pose($lane, $ship, $progress);
            [$speed, $from] = trialWind($chart->regionForScene('sea:mediterranean', $p['x'], $p['z']), $time);
            $rate = FleetWeather::pace($chart->rules->seaStateFor($speed)->value, $from, $speed, $p['heading']);
            $frames[] = pack('JC', $progress, $rate);
            $progress += PassageClock::advance(1800000, $rate);
        }
        $clocks[$ship['id']] = new PassageClock($times, $frames);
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
