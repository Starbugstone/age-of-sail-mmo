<?php
// Offline deep-water movement reference. Inputs come from the deterministic parity runner.
declare(strict_types=1);

function data(string $path): array
{
    return json_decode(file_get_contents(__DIR__ . '/../../shared/data/' . $path), true, flags: JSON_THROW_ON_ERROR);
}

function smoothWeight(float $x): float
{
    $u = max(0, min(1, $x));
    return $u * $u * (3 - 2 * $u);
}

function polarAt(array $polar, float $angle): float
{
    $angles = $polar['twaDeg'];
    $factors = $polar['speedFactor'];
    for ($i = 1; $i < count($angles); ++$i) {
        if ($angle <= $angles[$i]) {
            $fraction = ($angle - $angles[$i - 1]) / ($angles[$i] - $angles[$i - 1]);
            return $factors[$i - 1] + $fraction * ($factors[$i] - $factors[$i - 1]);
        }
    }
    return end($factors);
}

function replay(array $trial, array $orders, array $hull, float $sea, array $voyage): array
{
    $dt = 1 / 30;
    $tau = 2 * M_PI;
    $load = $trial['loadFraction'];
    $mass = 1 + $load * $hull['cargoCapacityKg'] / $hull['massEmptyKg'];
    $wind = $trial['windMs'];
    $gale = smoothWeight(($wind - 12) / 10);
    $polar = $hull['polar'];
    $firstDrive = array_key_first(array_filter($polar['speedFactor']));
    $edge = deg2rad($polar['twaDeg'][$firstDrive - 1]);
    $heading = deg2rad($trial['headingDeg']);
    $x = $z = $yaw = $speed = 0.0;
    $checkpoints = [];

    foreach ($orders as $order) {
        $power = ['full' => 1, 'reefed' => 0.6, 'furled' => 0][$order['sails']];
        $efficiency = 1 - ($order['sails'] === 'full' ? 0.48 : 0.12) * $gale;
        for ($tick = 0; $tick < $order['ticks']; ++$tick) {
            $angle = min($heading, $tau - $heading); // fixed northerly wind
            $drive = polarAt($polar, rad2deg($angle)) * $wind * $power;
            $target = $sea * $efficiency * min($drive, $hull['maxSpeedMs']) / $mass ** 0.22;
            $coast = $hull['coastTimeSec'] * ($order['sails'] === 'furled' ? $voyage['furledCoastFactor'] : 1);
            $response = $target < $speed ? $coast : $hull['accelTimeSec'];
            $speed += ($target - $speed) * -expm1(-$dt / ($response * (1 + 0.65 * ($mass - 1))));

            $recovery = smoothWeight(rad2deg($edge - $angle)) * smoothWeight(1 - $speed / 0.8);
            $authority = min(1, 0.04 + 0.18 * $recovery + $speed / (0.49 * $hull['maxSpeedMs']));
            $rate = $hull['maxYawRateRadS'] * (1 - $recovery) + $edge / (0.22 * $voyage['ironsRecoverySec']) * $recovery;
            $desiredYaw = $order['rudder'] * $authority * $rate / (1 + 0.27 * $load);
            $maxChange = $dt * $hull['yawAccelRadS2'] / (1 + 0.32 * $load);
            $yaw += min($maxChange, max(-$maxChange, $desiredYaw - $yaw));
            $heading = fmod($heading + $yaw * $dt + $tau, $tau);
            $turn = smoothWeight(abs($yaw) * (1 + 0.27 * $load) / $hull['maxYawRateRadS']);
            $scale = $voyage['groundScale'] + $turn * ($voyage['hardTurnScale'] - $voyage['groundScale']);
            $x += sin($heading) * $speed * $dt * $scale;
            $z += cos($heading) * $speed * $dt * $scale;
        }
        $checkpoints[] = compact('x', 'z', 'heading', 'speed', 'yaw');
    }
    return $checkpoints;
}

$request = json_decode(stream_get_contents(STDIN), true, flags: JSON_THROW_ON_ERROR);
$voyage = data('sailing/voyage.json');
$weather = data('ocean/weather.json')['passageSpeedFactor'];
$hulls = [];
foreach (glob(__DIR__ . '/../../shared/data/ships/*.json') as $path) {
    $hull = json_decode(file_get_contents($path), true, flags: JSON_THROW_ON_ERROR);
    $hulls[$hull['id']] = $hull;
}
$result = [];
foreach ($request['trials'] as $trial) {
    $result[] = replay($trial, $request['orders'], $hulls[$trial['hull']], $weather[$trial['seaState']], $voyage);
}
echo json_encode($result, JSON_THROW_ON_ERROR), PHP_EOL;
