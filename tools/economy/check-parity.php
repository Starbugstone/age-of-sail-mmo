<?php
// Run from the repository root with 64-bit PHP: php tools/economy/check-parity.php
declare(strict_types=1);

require_once __DIR__ . '/daily-fishing.php';
require_once __DIR__ . '/regional-events.php';

function checkParity(bool $ok, string $message): void
{
    if (!$ok) {
        throw new RuntimeException($message);
    }
}

function rejectsInvalid(callable $run): void
{
    try {
        $run();
    } catch (InvalidArgumentException) {
        return;
    }
    throw new RuntimeException('Invalid schedule input accepted');
}

$read = static fn(string $path) => json_decode(
    file_get_contents(__DIR__ . '/../../shared/data/' . $path), true, flags: JSON_THROW_ON_ERROR
);
$region = $read('world/lab-region/manifest.json');
$catalogue = $read('economy/fishing-grounds.json');
$layout = $read('economy/fishing-areas.json');
$vectors = $read('economy/fishing-parity.json')['vectors'];
$centres = static fn(array $day) => dailyFishingCentres($day, $region, $catalogue, $layout);
checkParity(count($vectors) > 0, 'Missing fishing vectors');
foreach ($vectors as $v) {
    checkParity(array_values($centres($v)) === $v['centres'], "Fishing parity on day {$v['utcDay']}, seed {$v['seed']}");
}

$contracts = $read('economy/lab-contracts.json');
$events = static fn(array $day) => regionalEvents($region['regionId'], $day, $contracts);
$fixture = $read('economy/event-parity.json');
checkParity($fixture['regionId'] === $region['regionId'], 'Incompatible event region');
checkParity(array_is_list($fixture['vectors']) && $fixture['vectors'], 'Missing event vectors');
$seen = [];
foreach ($fixture['vectors'] as $v) {
    $draw = "{$v['utcDay']}/{$v['seed']}";
    checkParity(!isset($seen[$draw]), "Duplicate event vector $draw");
    $seen[$draw] = true;
    checkParity($events($v) === $v, "Event parity for day/seed $draw");
}

// Public test bytes only. Pin the HMAC domain, UTC boundary and unsigned big-endian conversion.
$key = pack('C*', ...range(0, 31));
$midnight = 20800 * 86400000;
$today = fishingDay('lab-region', $midnight, $key);
checkParity($today === ['seed' => 29214048, 'utcDay' => 20800], 'Midnight draw');
checkParity(fishingDay('lab-region', 0, $key) === ['seed' => 2729511526, 'utcDay' => 0], 'Unsigned draw');
checkParity(fishingDay('lab-region', $midnight - 1, $key) === ['seed' => 10342757, 'utcDay' => 20799], 'Previous day');
checkParity(fishingDay('lab-region', $midnight + 86399999, $key) === $today, 'Late join or reconnect');
checkParity(fishingDay('other-region', $midnight, $key)['seed'] !== $today['seed'], 'Region separation');
checkParity(fishingDay('lab-region', $midnight, strrev($key))['seed'] !== $today['seed'], 'World separation');

// Even a collision in the 32-bit draw must move both circles across midnight.
$now = $centres($today);
$previous = $centres(['seed' => $today['seed'], 'utcDay' => $today['utcDay'] - 1]);
foreach ($catalogue['grounds'] as $ground) {
    $id = $ground['id'];
    $d = hypot($previous[$id]['x'] - $now[$id]['x'], $previous[$id]['z'] - $now[$id]['z']);
    checkParity($d > 2 * $ground['radiusM'], "Consecutive days overlap at $id");
}

foreach (['', 'wrong/id', "lab-region\n", str_repeat('r', 65)] as $id) {
    rejectsInvalid(fn() => fishingDay($id, $midnight, $key));
}
rejectsInvalid(fn() => fishingDay('lab-region', $midnight, ''));
rejectsInvalid(fn() => fishingDay('lab-region', -1, $key));
rejectsInvalid(fn() => fishingDay('lab-region', 4294967296 * 86400000, $key));
foreach ([-1, 0.5, '1', null, 4294967296] as $n) {
    rejectsInvalid(fn() => $centres(['seed' => $n] + $today));
    rejectsInvalid(fn() => $centres(['utcDay' => $n] + $today));
    rejectsInvalid(fn() => $events(['seed' => $n] + $today));
    rejectsInvalid(fn() => $events(['utcDay' => $n] + $today));
}
rejectsInvalid(fn() => regionalEvents('lab-region', $today, ['rescue' => ['sites' => []]]));
$bad = $layout;
$bad['areas'][1]['banks'][1] = [];
rejectsInvalid(fn() => dailyFishingCentres($today, $region, $catalogue, $bad));
$bad = $layout;
$bad['areas'][0]['banks'][0][0]['x'] = $region['bounds']['minX'];
rejectsInvalid(fn() => dailyFishingCentres($today, $region, $catalogue, $bad));
$bad = $layout;
$bad['areas'][1]['groundId'] = $bad['areas'][0]['groundId'];
rejectsInvalid(fn() => dailyFishingCentres($today, $region, $catalogue, $bad));
rejectsInvalid(fn() => dailyFishingCentres($today, $region, $catalogue, ['regionId' => 'other'] + $layout));

echo count($vectors), ' fishing vectors, ', count($fixture['vectors']), ' event vectors, ',
    'UTC rollover, seed collisions and input checks passed on PHP ', PHP_VERSION, PHP_EOL;
