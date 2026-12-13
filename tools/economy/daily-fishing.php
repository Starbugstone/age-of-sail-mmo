<?php
// Pure 64-bit PHP reference. Only the server supplies the clock, world key and region data.
declare(strict_types=1);

require_once __DIR__ . '/../schedule-word.php';

function fishingId(mixed $id): string
{
    if (!is_string($id) || strlen($id) > 64 || !preg_match('/^[a-z0-9]+(?:-[a-z0-9]+)*$/D', $id)) {
        throw new InvalidArgumentException('Invalid fishing identifier');
    }
    return $id;
}

function fishingInteger(mixed $value, int $min, int $max): int
{
    if (!is_int($value) || $value < $min || $value > $max) {
        throw new InvalidArgumentException('Invalid fishing integer');
    }
    return $value;
}

/** @return array{seed: int, utcDay: int} One public draw for the whole region. */
function fishingDay(string $regionId, int $serverTimeMs, #[SensitiveParameter] string $worldSecret): array
{
    fishingId($regionId);
    if (strlen($worldSecret) !== 32 || $serverTimeMs < 0) {
        throw new InvalidArgumentException('Invalid fishing key or server clock');
    }
    $utcDay = fishingInteger(intdiv($serverTimeMs, 86400000), 0, 0xffffffff);
    $digest = hash_hmac('sha256', "aos/fishing/v1/$regionId/$utcDay", $worldSecret, true);
    return ['seed' => unpack('N', $digest)[1], 'utcDay' => $utcDay];
}

/**
 * Replay only with server data. The offline placement test certifies terrain for all offsets.
 * @return array<string, array{x: int, z: int}> Centres by stable ground ID, in layout order.
 */
function dailyFishingCentres(array $day, array $region, array $catalogue, array $layout): array
{
    $seed = fishingInteger($day['seed'] ?? null, 0, 0xffffffff);
    $utcDay = fishingInteger($day['utcDay'] ?? null, 0, 0xffffffff);
    $regionId = fishingId($region['regionId'] ?? null);
    foreach ([$catalogue, $layout] as $source) {
        if (($source['version'] ?? null) !== 1 || ($source['regionId'] ?? null) !== $regionId) {
            throw new InvalidArgumentException('Incompatible fishing data');
        }
    }

    $grounds = $catalogue['grounds'] ?? null;
    $areas = $layout['areas'] ?? null;
    if (!is_array($grounds) || !array_is_list($grounds) || !$grounds || count($grounds) > 32
        || !is_array($areas) || !array_is_list($areas) || count($areas) !== count($grounds)) {
        throw new InvalidArgumentException('Invalid fishing areas');
    }
    $radii = [];
    foreach ($grounds as $ground) {
        $id = fishingId($ground['id'] ?? null);
        $radii[$id] = fishingInteger($ground['radiusM'] ?? null, 1, 4000);
    }

    $clearance = fishingInteger($layout['hullClearanceM'] ?? null, 0, 1000);
    foreach (['X', 'Z'] as $axis) {
        $min[$axis] = fishingInteger($region['bounds']['min' . $axis] ?? null, -2147483648, 2147483647);
        $max[$axis] = fishingInteger($region['bounds']['max' . $axis] ?? null, -2147483648, 2147483647);
    }

    $centres = [];
    foreach ($areas as $area) {
        $id = fishingId($area['groundId'] ?? null);
        $banks = $area['banks'] ?? null;
        if (!isset($radii[$id]) || isset($centres[$id])) {
            throw new InvalidArgumentException('Unknown or duplicate ground');
        }
        if (!is_array($banks) || !array_is_list($banks) || count($banks) !== 2) {
            throw new InvalidArgumentException('Expected two fishing banks');
        }
        $offset = fishingInteger($area['offsetM'] ?? null, 0, 1000);
        $reach = $radii[$id] + $offset + $clearance;
        foreach ($banks as $bank) {
            if (!is_array($bank) || !array_is_list($bank) || !$bank || count($bank) > 64) {
                throw new InvalidArgumentException('Invalid fishing bank');
            }
            foreach ($bank as $origin) {
                fishingInteger($origin['x'] ?? null, $min['X'] + $reach, $max['X'] - $reach);
                fishingInteger($origin['z'] ?? null, $min['Z'] + $reach, $max['Z'] - $reach);
            }
        }

        $key = "$regionId/fishing/1/$utcDay/$seed/$id";
        $bank = $banks[$utcDay % 2];
        $origin = $bank[scheduleWord("$key/bank") % count($bank)];
        foreach (['x', 'z'] as $axis) {
            $centres[$id][$axis] = $origin[$axis] + scheduleWord("$key/$axis") % (2 * $offset + 1) - $offset;
        }
    }
    return $centres;
}
