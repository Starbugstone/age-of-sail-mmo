<?php

declare(strict_types=1);

use App\Market\MarketRules;
use App\Movement\MerchantFleet;
use App\Movement\Shipping;
use Doctrine\DBAL\Connection;
use Symfony\Component\Cache\Adapter\ArrayAdapter;

require __DIR__.'/../../backend/vendor/autoload.php';

// Offline control with the built-in fleet only. Never open a game database or read player stock.
$dir = __DIR__.'/../../shared/data';
$emptyAssignments = new class extends Connection {
    public function __construct()
    {
    }

    public function fetchAllAssociative(string $query, array $params = [], array $types = []): array
    {
        if (!str_contains($query, 'FROM merchant_assignment')) {
            throw new LogicException('Unexpected fleet query.');
        }

        return [];
    }
};
$rules = new MarketRules($dir, is_numeric($argv[1] ?? null) ? (int) $argv[1] : null);
$voyages = in_array('--voyages', $argv, true);
$windows = $episodes = $urgent = [];
$urgentThreshold = json_decode(file_get_contents($dir.'/economy/rumours.json'), true, flags: JSON_THROW_ON_ERROR)['food']['urgentPercent'] / 100;
$delays = json_decode(file_get_contents($dir.'/economy/market-events.json'), true, flags: JSON_THROW_ON_ERROR)['foodDelays'];
$stillHungry = array_fill_keys([2, 4, 6, 8, 12, 24], 0);
$eligible = $stillHungry;
$shipping = new Shipping($dir, new ArrayAdapter(), new MerchantFleet($dir, $emptyAssignments));
$atlas = json_decode(file_get_contents($dir.'/world/mediterranean/atlas.json'), true, flags: JSON_THROW_ON_ERROR);
$tuning = json_decode(file_get_contents($dir.'/economy/coastal-markets.json'), true, flags: JSON_THROW_ON_ERROR);
$threshold = $tuning['foodTrial']['shortPercent'] / 100;
$first = $rules->tick(strtotime('2026-12-15 00:00:00 UTC'));
$end = $first + 14 * 48;
$streams = $shipping->streams(null, $rules->tickStartMs($first) - $rules->merchantWindowMs());
$counts = array_fill($first, $end - $first, 0);
$durations = [];
$byRank = array_fill(1, 4, 0);
// Measure a hypothetical arrival at each hungry quay without changing the next sample.
$relief = [4 => 0, 12 => 0];
$trials = 0;
$subsequent = [0 => 0, 4 => 0, 12 => 0];
$samples = $low = $empty = $affected = $fish = 0;
foreach ($atlas['towns'] as ['id' => $port, 'rank' => $rank]) {
    $history = [];
    $rows = [];
    $deliveries = [];
    $followUntil = -1;
    $start = null;
    $hit = false;
    for ($tick = $first; $tick < $end; ++$tick) {
        $food = $rules->food($port, $rank, $tick, $rows);
        $lines = $rules->lines($port, $rank, $tick);
        $ms = $rules->tickStartMs($tick);
        $fullest = 0;
        $market = $merchant = [];
        $cratesNeeded = null;
        foreach ($food as $good => $units) {
            $rows[$good] = compact('units', 'tick');
            $line = $lines[$good];
            $merchant[$good] = $rules->merchant($line, $streams[$port][$good] ?? [], $ms);
            $stock = max(0, min($units + $merchant[$good], 2 * $line['target']));
            $market[$good] = ['units' => $stock, 'tick' => $tick, 'merchant_flow' => $merchant[$good]];
            $fullest = max($fullest, $stock / $line['target']);
            if ('fresh-fish' === $good) {
                $cratesNeeded = (int) ceil($threshold * $line['target']) - $stock;
            }
        }
        // Replay one sale at the first hungry tick of each complete disruption. Follow
        // the same town until 12 hours after the carts return, including any relapse.
        if ($tick <= $followUntil) {
            $subsequent[0] += (int) ($fullest < $threshold);
            foreach ($deliveries as $crates => $saved) {
                $best = 0;
                foreach ($rules->food($port, $rank, $tick, $saved) as $good => $units) {
                    $deliveries[$crates][$good] = compact('units', 'tick');
                    $best = max($best, ($units + $merchant[$good]) / $lines[$good]['target']);
                }
                $subsequent[$crates] += (int) ($best < $threshold);
            }
        } elseif ($fullest < $threshold && null !== $cratesNeeded) {
            $delay = $rules->events()->foodDelays($port, $rank, $tick, $tick + 1)[0] ?? null;
            if ($delay && $delay[0] >= $first && $delay[1] + 24 < $end) {
                ++$trials;
                $followUntil = $delay[1] + 24;
                foreach (array_keys($relief) as $crates) {
                    $deliveries[$crates] = $market;
                    $deliveries[$crates]['fresh-fish']['units'] += $crates;
                }
            }
        }
        if ($voyages && $fullest < $urgentThreshold) {
            $urgent[$port][] = $tick;
        }
        $history[$tick] = $fullest < $threshold;
        ++$samples;
        $low += (int) ($fullest < 0.5);
        $empty += (int) ($fullest <= 0);
        if ($fullest < $threshold) {
            ++$counts[$tick];
            ++$byRank[$rank];
            if (null !== $cratesNeeded) {
                ++$fish;
                foreach (array_keys($relief) as $crates) {
                    $relief[$crates] += (int) ($crates >= $cratesNeeded);
                }
            }
            $start ??= $tick;
            $hit = true;
        } elseif (null !== $start) {
            if ($start > $first) {
                $duration = ($tick - $start) / 2;
                $durations[] = $duration;
                $draw = $rules->events()->foodDelays($port, $rank, $start, $start + 1)[0] ?? null;
                $length = $draw ? $draw[1] - $draw[0] : 0;
                $episodes[$length >= $delays['regionalTicks'] ? 'regional' : ($length > $delays['maxTicks'] ? 'extended' : 'local')][] = $duration;
            }
            $start = null;
        }
    }
    if ($hit) {
        $windows[$port] = array_keys(array_filter($history));
        foreach ($windows[$port] as $at) {
            foreach ($stillHungry as $hours => $n) {
                $arrival = $at + 2 * $hours;
                if ($arrival < $end) {
                    ++$eligible[$hours];
                    $stillHungry[$hours] += (int) $history[$arrival];
                }
            }
        }
    }
    $affected += (int) $hit;
}
// Omit episodes cut off at either end of the observation period.
sort($durations);
$middle = intdiv(count($durations), 2);
$median = $durations ? ($durations[$middle] + $durations[count($durations) - 1 - $middle]) / 2 : null;

if ($voyages) {
    echo json_encode(compact('first', 'end', 'windows', 'urgent'), JSON_THROW_ON_ERROR);
    exit;
}
foreach ($episodes as $type => $lengths) {
    sort($lengths);
    $mid = intdiv(count($lengths), 2);
    $episodes[$type] = ['count' => count($lengths), 'medianHours' => ($lengths[$mid] + $lengths[count($lengths) - 1 - $mid]) / 2];
}
echo json_encode([
    'episodesByDisruption' => $episodes,
    'eligible' => $eligible, 'stillFamished' => $stillHungry,
    'samples' => $samples, 'belowHalf' => $low, 'famished' => array_sum($counts), 'empty' => $empty,
    'affectedPorts' => $affected, 'famishedByRank' => $byRank, 'famishedWithFish' => $fish,
    'immediateReliefByCrates' => $relief,
    'deliveryTrials' => $trials, 'laterFamishedTicksByCrates' => $subsequent,
    'concurrent' => [min($counts), round(array_sum($counts) / count($counts), 1), max($counts)],
    'completeEpisodes' => count($durations), 'medianHours' => $median,
    'maxHours' => $durations ? max($durations) : null,
], JSON_PRETTY_PRINT|JSON_THROW_ON_ERROR)."\n";
