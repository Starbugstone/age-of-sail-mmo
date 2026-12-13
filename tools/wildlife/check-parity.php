<?php
// Independent arithmetic reference for 64-bit PHP. The server journal will also replay encounters.
declare(strict_types=1);

require_once __DIR__ . '/../schedule-word.php';

function floorWindow(int $utc, int $width): int
{
    return intdiv($utc, $width) - (int) ($utc % $width < 0);
}

$vectors = json_decode(file_get_contents(__DIR__ . '/../../shared/data/wildlife/parity.json'), true, flags: JSON_THROW_ON_ERROR);
foreach ($vectors['hashes'] as $v) {
    if (scheduleWord($v['key']) !== $v['hash']) {
        throw new RuntimeException($v['key']);
    }
}
foreach ($vectors['thresholds'] as $v) {
    $roll = scheduleWord($v['key']) % 10000;
    if ($roll !== $v['roll'] || ($roll < $v['threshold']) !== $v['accepted']) {
        throw new RuntimeException('Chance threshold mismatch at ' . $v['key']);
    }
}
foreach ($vectors['windows'] as $v) {
    $window = floorWindow($v['utc'], 600);
    if ($window !== $v['window'] || $v['utc'] - $window * 600 !== $v['offset'] || floorWindow($v['utc'], 1800) !== $v['zone']) {
        throw new RuntimeException('Window mismatch at ' . $v['utc']);
    }
}
echo "Shared hashes, chance boundaries and UTC windows match on PHP ", PHP_VERSION, PHP_EOL;
