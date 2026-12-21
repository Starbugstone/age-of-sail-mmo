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

function steerageWeight(array $hull, float $speed): float
{
    return smoothWeight(($speed - $hull['rowingSpeedMs']) / (0.49 * $hull['maxSpeedMs'] - $hull['rowingSpeedMs']));
}

function travelScale(float $yaw, float $cruisingYaw, array $voyage, float $way): float
{
    $turn = (1 - $way) * smoothWeight(abs($yaw) / $cruisingYaw);
    return $voyage['groundScale'] + $turn * ($voyage['hardTurnScale'] - $voyage['groundScale']);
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
function stepAtAnchor(array &$pose, array $gear, array $voyage, array $hull, float $load, float $cruisingYaw, float $yawAccel, float $wind, float $from, float $dt): void
{
    $length = $hull['lengthM'];
    $anchor = $pose['anchor'];
    $point = $anchor['point'];
    $before = $pose['speed'] * travelScale($pose['yaw'], $cruisingYaw, $voyage, steerageWeight($hull, $pose['speed']));
    $radius = $length * $gear['swingLengths'];
    $ox = $pose['x'] - $point['x'];
    $oz = $pose['z'] - $point['z'];
    $sin = sin($pose['heading']);
    $cos = cos($pose['heading']);
    $along = $ox * $sin + $oz * $cos;
    $across = $ox * $cos - $oz * $sin;
    $room = sqrt(max(0, $radius ** 2 - $across ** 2)) - $along;
    $brake = $gear['brakeMs2'] / (1 + 0.25 * $load);
    $stopSec = min($pose['speed'] / $brake, $before > 0 ? 2 * max(0, $room) / $before : 0);
    $speed = $stopSec > $dt ? $pose['speed'] * (1 - $dt / $stopSec) : 0;

    $pressure = min(1, max(0, $wind / 6));
    $limit = $gear['windTurnRadS'] * $pressure;
    $easeSec = max($dt, $limit / $yawAccel);
    $windYaw = max(-$limit, min($limit, angleDelta($pose['heading'], $from) / $easeSec));
    $carry = $speed > 0 ? sqrt($speed / $pose['speed']) : 0;
    $delta = ($windYaw - $pose['yaw']) * (1 - $carry);
    $pose['yaw'] += max(-$yawAccel * $dt, min($yawAccel * $dt, $delta));
    $pose['heading'] = fmod($pose['heading'] + $pose['yaw'] * $dt + 2 * M_PI, 2 * M_PI);
    $after = $speed * travelScale($pose['yaw'], $cruisingYaw, $voyage, steerageWeight($hull, $speed));

    $remaining = max(0, $anchor['weighRemainingSec'] - $dt);
    $weighing = $anchor['phase'] === 'weighing';
    $tether = $weighing ? $remaining / $gear['weighSec'] : 1;
    $bowDistance = hypot($along + $length / 2, $across);
    $paidOut = smoothWeight($bowDistance / ($gear['driftMs'] * $gear['handoffSec']));
    $ease = static fn(float $v): float => 1 - $paidOut * $tether * (1 - smoothWeight($v / ($brake * $gear['handoffSec'])));
    $travel = ($before * $ease($pose['speed']) + $after * $ease($speed)) * 0.5 * min($dt, $stopSec);
    $fx = sin($pose['heading']);
    $fz = cos($pose['heading']);
    $pose['x'] += $fx * $travel;
    $pose['z'] += $fz * $travel;

    $weight = 1 - smoothWeight($travel / ($dt * 3 * $gear['driftMs']));
    if ($weight > 0) {
        $tx = $point['x'] - $length * sin($from) - $pose['x'];
        $tz = $point['z'] - $length * cos($from) - $pose['z'];
        $driftSec = $pressure * $dt * $tether * $weight;
        $blend = min(-expm1(-$driftSec / $gear['settleSec']), $gear['driftMs'] * $driftSec / max(1, hypot($tx, $tz)));
        $holding = $speed > 0 ? 0 : ($pose['speed'] > 0 || $anchor['phase'] === 'setting' ? 0.5 : 1);
        $moving = (1 - $holding) * $paidOut;
        $astern = min(0, $tx * $fx + $tz * $fz);
        $pose['x'] += ($holding * $tx + $moving * ($tx - $astern * $fx)) * $blend;
        $pose['z'] += ($holding * $tz + $moving * ($tz - $astern * $fz)) * $blend;
    }
    $dx = $pose['x'] - $point['x'];
    $dz = $pose['z'] - $point['z'];
    $distance = hypot($dx, $dz);
    if ($distance > $radius) {
        $pose['x'] = $point['x'] + $dx * $radius / $distance;
        $pose['z'] = $point['z'] + $dz * $radius / $distance;
        $speed = 0.0;
    }
    $pose['speed'] = $speed;
    if ($weighing) {
        $anchor['weighRemainingSec'] = $remaining;
        if ($remaining < 1e-9) $anchor = null;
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
    $inertia = 1 + 0.65 * ($mass - 1);
    $steerageSpeed = 0.49 * $hull['maxSpeedMs'];
    $cruisingYaw = $hull['maxYawRateRadS'] / (1 + 0.27 * $load);
    $yawAccel = $hull['yawAccelRadS2'] / (1 + 0.32 * $load);
    $wind = $trial['windMs'];
    $gale = smoothWeight(($wind - 12) / 10);
    // sailingWindMs in model.ts: the sails drive with real light air lifted to a floor.
    $sailingWind = $wind >= $voyage['sailingWindFullMs']
        ? $wind
        : $voyage['sailingWindFloorMs'] + (1 - $voyage['sailingWindFloorMs'] / $voyage['sailingWindFullMs']) * max(0, $wind);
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
                stepAtAnchor($pose, $gear, $voyage, $hull, $load, $cruisingYaw, $yawAccel, $wind, $from, $dt);
                continue;
            }
            $angle = abs(angleDelta($heading, $from));
            $drive = polarAt($polar, rad2deg($angle)) * $sailingWind * $power;
            $target = $sea * $efficiency * min($drive, $hull['maxSpeedMs']) / $mass ** 0.22;
            $target = max($target, $pull * $hull['rowingSpeedMs'] / $mass ** 0.22);
            $coast = $hull['coastTimeSec'] * ($order['sails'] === 'furled' ? $voyage['furledCoastFactor'] : 1);
            $response = $target < $speed ? $coast : $hull['accelTimeSec'];
            $speed += ($target - $speed) * -expm1(-$dt / ($response * $inertia));

            $recovery = (1 - $pull) * smoothWeight(rad2deg($edge - $angle)) * smoothWeight(1 - $speed / 0.8);
            $floor = 0.04 + 0.18 * $recovery;
            $floor += $pull * ($voyage['rowingHelmFloor'] - $floor);
            $authority = min(1, $floor + $speed / $steerageSpeed);
            $rate = $hull['maxYawRateRadS'] * (1 - $recovery) + $edge / (0.22 * $voyage['ironsRecoverySec']) * $recovery;
            $desiredYaw = $order['rudder'] * $authority * $rate / (1 + 0.27 * $load);
            $way = steerageWeight($hull, $speed);
            $yawTau = $voyage['helmEase'] * $way * $hull['maxYawRateRadS'] / $yawAccel;
            $error = $desiredYaw - $yaw;
            $delta = $yawTau > 0 && abs($error) > 1e-8 ? $error * -expm1(-$dt / $yawTau) : $error;
            $yaw += min($yawAccel * $dt, max(-$yawAccel * $dt, $delta));
            $heading = fmod($heading + $yaw * $dt + $tau, $tau);
            $turnDrag = $voyage['turnDragPerRad'] * $way * $yaw * $yaw / ($cruisingYaw * $inertia);
            $speed *= exp(-$turnDrag * $dt);
            $scale = travelScale($yaw, $cruisingYaw, $voyage, $way);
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
    if (in_array(basename($path), ['guns.json', 'repairs.json'], true)) {
        continue;
    }
    $hull = json_decode(file_get_contents($path), true, flags: JSON_THROW_ON_ERROR);
    $hulls[$hull['id']] = $hull;
}
$result = [];
foreach ($request['trials'] as $trial) {
    if (isset($trial['battery'])) {
        $guns = data('ships/guns.json')['guns'];
        $kg = 0;
        foreach ($trial['battery'] as $pair) {
            [, $calibre] = explode('-', $pair);
            $kg += 2 * $guns[$calibre]['massKg'];
        }
        $trial['loadFraction'] = $kg / $hulls[$trial['hull']]['cargoCapacityKg'];
    }
    $result[] = replay($trial, $request['orders'], $hulls[$trial['hull']], $weather[$trial['seaState']], $voyage, $gear, $ports);
}
echo json_encode($result, JSON_THROW_ON_ERROR), PHP_EOL;
