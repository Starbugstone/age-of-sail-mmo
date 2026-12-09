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

function angleDelta(float $from, float $to): float
{
    $angle = fmod($to - $from, 2 * M_PI);
    if ($angle < 0) $angle += 2 * M_PI;
    return $angle > M_PI ? $angle - 2 * M_PI : $angle;
}

/** Constant-depth water in these fixtures. The anchor point and depth come from the simulated bow. */
function orderAnchor(?array $anchor, bool $down, float $depth, float $pierDistance, array $gear, float $length, float $x, float $z, float $heading): ?array
{
    if ($down && $anchor === null && $depth <= $gear['maxDepthM'] && $pierDistance > ($gear['swingLengths'] + 0.5) * $length) {
        return [
            'point' => ['x' => $x + sin($heading) * $length / 2, 'z' => $z + cos($heading) * $length / 2],
            'phase' => 'setting',
            'weighRemainingSec' => 0.0,
        ];
    }
    if (!$down && $anchor !== null && $anchor['phase'] !== 'weighing') {
        $anchor['phase'] = 'weighing';
        $anchor['weighRemainingSec'] = $gear['weighSec'];
    }
    return $anchor;
}

/** Reference anchor tick before terrain or fleet contacts. */
function stepAtAnchor(array &$pose, array $gear, array $voyage, float $length, float $load, float $wind, float $from, float $dt): void
{
    $anchor = $pose['anchor'];
    $point = $anchor['point'];
    $speed = max(0, $pose['speed'] - $gear['brakeMs2'] * $dt / (1 + 0.25 * $load));
    $pressure = min(1, max(0, $wind / 6));
    $limit = $gear['windTurnRadS'] * $pressure * $dt;
    $angle = angleDelta($pose['heading'], $from);
    $turn = max(-$limit, min($limit, $angle));
    $pose['heading'] = fmod($pose['heading'] + $turn + 2 * M_PI, 2 * M_PI);
    $pose['yaw'] = $turn / $dt;
    $travel = ($pose['speed'] + $speed) * 0.5 * $dt * $voyage['groundScale'];
    $pose['x'] += sin($pose['heading']) * $travel;
    $pose['z'] += cos($pose['heading']) * $travel;
    if ($speed == 0) {
        $blend = -expm1(-$pressure * $dt / $gear['settleSec']);
        $pose['x'] += ($point['x'] - $length * sin($from) - $pose['x']) * $blend;
        $pose['z'] += ($point['z'] - $length * cos($from) - $pose['z']) * $blend;
    }
    $dx = $pose['x'] - $point['x'];
    $dz = $pose['z'] - $point['z'];
    $radius = $length * $gear['swingLengths'];
    $distance = hypot($dx, $dz);
    if ($distance > $radius) {
        $pose['x'] = $point['x'] + $dx * $radius / $distance;
        $pose['z'] = $point['z'] + $dz * $radius / $distance;
        $speed = 0.0;
    }
    $pose['speed'] = $speed;
    if ($anchor['phase'] === 'weighing') {
        $anchor['weighRemainingSec'] = max(0, $anchor['weighRemainingSec'] - $dt);
        if ($anchor['weighRemainingSec'] < 1e-9) $anchor = null;
    } elseif ($speed == 0) {
        $anchor['phase'] = 'holding';
    }
    $pose['anchor'] = $anchor;
}

function replay(array $trial, array $orders, array $hull, float $sea, array $voyage, array $gear, array $ports): array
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
    $anchor = null;
    $rowing = false;
    $deployment = 0.0;
    $mooredAt = null;
    // The sailing and anchor steps share the same position, yaw and speed.
    $pose = ['x' => &$x, 'z' => &$z, 'heading' => &$heading, 'speed' => &$speed, 'yaw' => &$yaw, 'anchor' => &$anchor];
    $checkpoints = [];

    foreach ($orders as $order) {
        $from = deg2rad($order['windFromDeg'] ?? 0);
        if (isset($order['dock'])) {
            $mooredAt = $order['dock'];
            $berth = $ports[$mooredAt]['berth'];
            $x = $berth['x'];
            $z = $berth['z'];
            $heading = deg2rad($berth['headingDeg']);
            $speed = $yaw = 0.0;
            $anchor = null;
            $rowing = false;
        }
        if ($order['castOff'] ?? false) $mooredAt = null;
        if ($mooredAt === null && array_key_exists('anchor', $order)) {
            $anchor = orderAnchor($anchor, $order['anchor'], $order['depthM'], $order['pierDistanceM'] ?? INF, $gear, $hull['lengthM'], $x, $z, $heading);
        }
        $power = ['full' => 1, 'reefed' => 0.6, 'furled' => 0][$order['sails']];
        $efficiency = 1 - ($order['sails'] === 'full' ? 0.48 : 0.12) * $gale;
        for ($tick = 0; $tick < $order['ticks']; ++$tick) {
            $rowing = $mooredAt === null && $anchor === null && ($order['rowing'] ?? $rowing);
            $deployment += $rowing ? $dt / $voyage['runOutSec'] : -$dt / $voyage['shipSweepsSec'];
            if ($deployment <= 1e-9) $deployment = 0.0;
            if ($deployment >= 1 - 1e-9) $deployment = 1.0;
            $phase = $rowing ? ($deployment === 1.0 ? 'rowing' : 'running-out') : ($deployment === 0.0 ? 'stowed' : 'shipping');
            $pull = smoothWeight(($deployment - $voyage['firstSweepCatch']) / (1 - $voyage['firstSweepCatch']));
            $sails = $anchor === null && $mooredAt === null ? $order['sails'] : 'furled';
            if ($mooredAt !== null) continue;
            if ($anchor !== null) {
                stepAtAnchor($pose, $gear, $voyage, $hull['lengthM'], $load, $wind, $from, $dt);
                continue;
            }
            $angle = abs(angleDelta($heading, $from));
            $drive = polarAt($polar, rad2deg($angle)) * $wind * $power;
            $target = $sea * $efficiency * min($drive, $hull['maxSpeedMs']) / $mass ** 0.22;
            $target = max($target, $pull * $hull['rowingSpeedMs'] / $mass ** 0.22);
            $coast = $hull['coastTimeSec'] * ($order['sails'] === 'furled' ? $voyage['furledCoastFactor'] : 1);
            $response = $target < $speed ? $coast : $hull['accelTimeSec'];
            $speed += ($target - $speed) * -expm1(-$dt / ($response * (1 + 0.65 * ($mass - 1))));

            $recovery = (1 - $pull) * smoothWeight(rad2deg($edge - $angle)) * smoothWeight(1 - $speed / 0.8);
            $floor = 0.04 + 0.18 * $recovery;
            $floor += $pull * ($voyage['rowingHelmFloor'] - $floor);
            $authority = min(1, $floor + $speed / (0.49 * $hull['maxSpeedMs']));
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
        $checkpoints[] = compact('x', 'z', 'heading', 'speed', 'yaw', 'sails', 'anchor', 'phase', 'deployment', 'mooredAt');
    }
    return $checkpoints;
}

$request = json_decode(stream_get_contents(STDIN), true, flags: JSON_THROW_ON_ERROR);
$voyage = data('sailing/voyage.json');
$gear = data('sailing/anchor.json');
$weather = data('ocean/weather.json')['passageSpeedFactor'];
$ports = array_column(data('economy/settlements.json')['settlements'], null, 'id');
$hulls = [];
foreach (glob(__DIR__ . '/../../shared/data/ships/*.json') as $path) {
    $hull = json_decode(file_get_contents($path), true, flags: JSON_THROW_ON_ERROR);
    $hulls[$hull['id']] = $hull;
}
$result = [];
foreach ($request['trials'] as $trial) {
    $result[] = replay($trial, $request['orders'], $hulls[$trial['hull']], $weather[$trial['seaState']], $voyage, $gear, $ports);
}
echo json_encode($result, JSON_THROW_ON_ERROR), PHP_EOL;
