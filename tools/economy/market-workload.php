<?php

declare(strict_types=1);

use App\Kernel;
use App\Market\PortMarket;
use App\Market\PortNews;
use App\Market\Tavern;
use App\Movement\MerchantFleet;
use App\Movement\Shipping;
use App\Weather\WeatherRegions;
use App\Weather\WeatherStore;
use App\World\WorldMap;
use Symfony\Component\Cache\Adapter\ArrayAdapter;

// Exercise the real repositories and MariaDB indexes without changing persistent data.
// Run in the project's php container with APP_ENV=test and a migrated test schema.
if ('test' !== getenv('APP_ENV') || 'cli' !== PHP_SAPI) {
    throw new RuntimeException('Run from the test CLI.');
}
require __DIR__.'/../../backend/tests/bootstrap.php';
require __DIR__.'/weather-trial.php';

$kernel = new Kernel('test', false);
$kernel->boot();
$services = $kernel->getContainer()->get('test.service_container');
$db = $services->get('doctrine.dbal.default_connection');
if (!str_ends_with($db->fetchOne('SELECT DATABASE()'), '_test')) {
    throw new RuntimeException('Expected a local test schema.');
}
foreach (['npc_passage', 'weather_refresh', 'weather_snapshot', 'merchant_assignment', 'port_stock', 'market_book_entry', 'market_stock_change'] as $name) {
    $db->executeStatement("CREATE TEMPORARY TABLE trial_schema LIKE $name");
    $db->executeStatement("ALTER TABLE trial_schema RENAME TO $name");
}
$weather = $services->get(WeatherStore::class);
$chart = $services->get(WeatherRegions::class)->catalogue();
$towns = $services->get(WorldMap::class)->settlements();
$market = $services->get(PortMarket::class);
$reports = $services->get(PortNews::class);
$now = intdiv(time(), 1800) * 1800000;
$venues = array_filter($towns, static fn (array $town): bool => in_array($town['name'], ['Venice', 'Barcelona', 'Alexandria', 'Valencia', 'Oran', 'Badalona'], true));
if (6 !== count($venues)) {
    throw new LogicException('Trial ports changed.');
}
$venues = array_values($venues);

function profileRequests(string $action, int $count, callable $run): void
{
    $samples = [];
    for ($i = 0; $i < $count; ++$i) {
        $start = hrtime(true);
        $run($i);
        $samples[] = (hrtime(true) - $start) / 1e6;
    }
    sort($samples);
    printf("%s n=%d total=%.1f ms p50=%.1f ms p95=%.1f ms\n", $action, $count, array_sum($samples), $samples[(int) ceil(0.5 * $count) - 1], $samples[(int) ceil(0.95 * $count) - 1]);
}

// Separate the JSON/cache work from weather-clock reads. Start with a new in-memory pool.
$root = __DIR__.'/../../shared/data';
$cache = new ArrayAdapter();
$fleet = new MerchantFleet($root, $db);
$ports = array_slice(array_column($towns, 'id'), 0, 48);
foreach (['cold', 'warm'] as $label) {
    $shipping = new Shipping($root, $cache, $fleet);
    profileRequests($label.' 48-port freight', 1, static fn () => $shipping->streams($ports, $now - 72 * 3600000));
}
unset($shipping, $cache, $fleet);

// Include a preceding anchor and 72h of published sailing history for freight.
profileRequests('weather publication', 145, static function (int $i) use ($weather, $chart, $now): void {
    $at = $now - (144 - $i) * 1800000;
    $rows = [];
    foreach ($chart->regions() as $region) {
        [$speed, $from] = trialWind($region->id, $at);
        $rows[] = ['region_id' => $region->id, 'observed_at_ms' => $at, 'fetched_at_ms' => $at, 'wind_from_deg' => $from,
            'wind_speed_ms' => $speed, 'gust_ms' => null, 'sea_state' => $chart->rules->seaStateFor($speed)->value,
            'cloud_cover' => null, 'precipitation_mm' => null, 'source' => 'fixture', 'stale' => false];
    }
    $weather->publish(['provider' => 'fixture', 'startedAtMs' => $at, 'nextRefreshDueMs' => $at + 1800000, 'fresh' => count($rows), 'stale' => 0, 'fallback' => 0, 'error' => null], $at, $rows);
});
$tavern = $services->get(Tavern::class);
profileRequests('harbour food reports', 6, static fn (int $i) => $tavern->foodReports($venues[$i]['id'], $now));
foreach ([10, 50, 100] as $n) {
    profileRequests('board', $n, static function (int $i) use ($venues, $market, $now): void {
        $town = $venues[$i % count($venues)];
        $market->listings($town['id'], $town['rank'], $now);
    });
    profileRequests('bulletin', $n, static function (int $i) use ($venues, $reports, $now): void {
        $reports->issue($venues[$i % count($venues)]['id'], $i + 1, $now);
    });
    profileRequests('lock and roll back', $n, static function (int $i) use ($venues, $db, $market): void {
        $town = $venues[$i % count($venues)];
        $db->beginTransaction();
        try {
            $market->lock($town['id'], $town['rank'], 'grain');
        } finally {
            $db->rollBack();
        }
    });
}
profileRequests('map survey', 1, static function () use ($market, $towns): void {
    $rows = iterator_count($market->publicQuotes(array_values($towns)));
    printf("%d quays, %d lines\n", count($towns), $rows);
});
printf("Peak allocation %.1f MiB\n", memory_get_peak_usage(true) / 1048576);
$db->close();
$kernel->shutdown();
