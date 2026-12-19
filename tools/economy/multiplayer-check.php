<?php

declare(strict_types=1);

namespace EconomyTrial;

require __DIR__.'/multiplayer-trial.php';

function check(bool $passed, string $reason): void
{
    if (!$passed) {
        throw new \RuntimeException($reason);
    }
}

$sea = new Sea(__DIR__.'/../../shared/data', [229], 2);
$port = $sea->routes[229]['a'];
$market = new Market($sea->rules);
$frame = $sea->frame($port, $sea->start);
$market->open($frame);
$grain = $market->board($port)['grain'];
$kg = $sea->rules->unitMassKg('grain');
$one = $sea->rules->quote($grain['line'], $grain['stock'], true, 1);
check(0 === $market->affordable($port, 'grain', $one - 1, $kg), 'Purse limit');
check(0 === $market->affordable($port, 'grain', $one, $kg - 1), 'Hold limit');
check(1 === $market->affordable($port, 'grain', $one, $kg), 'Exact limits');

$rows = [];
foreach ($market->board($port) as $good => $item) {
    if (!in_array($good, \App\Market\FoodStores::IDS, true)) {
        continue;
    }
    $price = $sea->rules->quote($market->board($port)[$good]['line'], $item['stock'], true, $item['stock']);
    check($price === $market->fill($port, $good, $item['stock'], true), 'Bulk quote mismatch');
    $rows[$good] = ['units' => 0, 'merchant_flow' => $item['merchant'], 'tick' => $frame['tick']];
}
check('Famished' === $market->board($port)['grain']['line']['cause'], 'Empty substitutes');
$orders = $market->orders;
try {
    $market->fill($port, 'grain', 1, true);
} catch (\LogicException $error) {
    check('Invalid trial order' === $error->getMessage(), 'Unexpected refusal');
}
check($orders === $market->orders && 0 === $market->board($port)['grain']['stock'], 'Second captain sold the same stock');
$fish = $market->board($port)['fresh-fish'];
$units = $fish['line']['target'];
$market->fill($port, 'fresh-fish', $units, false);
$rows['fresh-fish']['units'] = $units;
check(!isset($market->board($port)['grain']['line']['cause']), 'Stale food premium');
for ($i = 1; $i <= 24; ++$i) {
    $now = $sea->frame($port, $sea->start + $i * $sea->step);
    $market->open($now);
}
$food = $sea->rules->food($port, $now['rank'], $now['tick'], $rows, $now['weather']);
foreach ($food as $good => $units) {
    $expected = max(0, min(2 * $now['lines'][$good]['target'], $units + $now['merchant'][$good]));
    check($expected === $market->board($port)[$good]['stock'], 'Merchant delivery double counted');
}

$case = run(2);
check($case === run(2), 'Replay diverged');
foreach ($case['buyouts'] as $town => $runs) {
    $rich = $runs[10];
    check($rich['kg'] > 0, "Surplus unavailable in $town");
    check(0 === $rich['emptyBells'] && 0 === $rich['extraFamishedBells'], "Stock denial in $town");
}
foreach ($case['fleets'] as $result) {
    check($result['orders'] > 0 && $result['groups']['fisher']['caught'] > 0, 'No player activity');
    check($result['opening'] + $result['sales'] - $result['purchases'] === $result['closing'], 'Silver imbalance');
}
echo "Purse, hold, competing orders, village reserves, food substitution, projection, ledger and two-day replay passed.\n";
