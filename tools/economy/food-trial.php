<?php

declare(strict_types=1);

use App\Market\FishingBoats;
use App\Market\MarketRules;
use App\Movement\MovementData;

require __DIR__.'/../../backend/vendor/autoload.php';

$dir = __DIR__.'/../../shared/data';
$rules = new MarketRules($dir);
$boats = new FishingBoats($dir, new MovementData($dir));
$routes = json_decode(file_get_contents($dir.'/world/mediterranean/fishing-boats.json'), true, flags: JSON_THROW_ON_ERROR);
$towns = array_column(json_decode(file_get_contents($dir.'/world/mediterranean/atlas.json'), true, flags: JSON_THROW_ON_ERROR)['towns'], 'rank', 'id');
$first = $rules->tick(strtotime('2026-12-15 00:00:00 UTC'));
$data = ['first' => $first, 'days' => 14];
$trips = $missed = $landed = 0;
for ($day = 0; $day < $data['days']; ++$day) {
    $totals = [];
    foreach ($routes as $id => $boat) {
        $kind = preg_split('/[-:]/', $boat['ground'])[0];
        for ($tick = $first + 48 * $day; $tick < $first + 48 * ($day + 1); ++$tick) {
            if (($tick - $boat['phase']) % $boat['period']) {
                continue;
            }
            $units = $boats->landing($id, $tick, $rules->tickStartMs($tick));
            $totals[$kind] = ($totals[$kind] ?? 0) + $units;
            $landed += $units;
            $units ? ++$trips : ++$missed;
        }
    }
    $data['crates'][] = $totals;
}
// Start with an empty quay. Strip the independent merchant overlay for cross-engine comparison.
foreach (['gn-3164603', 'gn-261604', 'gn-3178784', 'gn-3176982', 'gn-3181402', 'gn-2504581', 'gn-146214'] as $port) {
    $rank = $towns[$port];
    $rows = array_map(fn () => ['units' => 0, 'tick' => $first], $rules->food($port, $rank, $first, []));
    $samples = match ($port) {
        'gn-2504581' => [0, 61, 104, 134, 138, 164, 672],
        'gn-146214' => [0, 273, 352, 353, 401, 672],
        default => [0, 1, 5, 11, 24, 48, 101, 672],
    };
    foreach ($samples as $offset) {
        $data['stores'][$port][$offset] = $rules->food($port, $rank, $first + $offset, $rows);
    }
}
$line = $rules->lines('gn-261604', $towns['gn-261604'], $first)['fresh-fish'] + ['substituteBp' => 0];
$data['line'] = $line;
foreach ([1, 5, 10, 16, 24, 48] as $n) {
    $data['sales'][] = [$n, $rules->quote($line, 0, false, $n), $rules->unit($line, $n, false)];
}
echo count($routes)." boats, $trips landings, $missed closed, $landed crates\n";
echo json_encode($data['sales'])."\n";
// A checkpoint in a quiet town must not change its later balance, including around events.
$checks = 0;
foreach ([0, 23, 144, 206] as $offset) {
    $tick = $first + $offset;
    foreach ($towns as $port => $rank) {
        $base = $rules->food($port, $rank, $tick, []);
        $saved = array_map(static fn (int $units) => compact('units') + ['tick' => $tick], $base);
        if ($rules->food($port, $rank, $tick + 17, $saved) !== $rules->food($port, $rank, $tick + 17, [])) {
            throw new RuntimeException("Checkpoint changed $port at tick $tick");
        }
        ++$checks;
    }
}
echo "$checks matching checkpoints\n";

if (in_array('--write', $argv, true)) {
    file_put_contents($dir.'/economy/food-parity.json', json_encode($data, JSON_PRETTY_PRINT|JSON_THROW_ON_ERROR)."\n");
}
