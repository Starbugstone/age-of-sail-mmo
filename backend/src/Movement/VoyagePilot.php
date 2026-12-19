<?php

declare(strict_types=1);

namespace App\Movement;

/** Automatic propulsion and tack choice. Planner still checks every resulting turn and run. */
final class VoyagePilot
{
    private const REJOIN_M = 350.0;
    private const OFF_COURSE_M = 80.0;

    private readonly Tuning $tuning;
    private readonly Voyage $voyage;
    private ?Planner $planner = null;

    /** @var array<string, float> */
    private array $angles = [];

    public function __construct(private readonly MovementData $data)
    {
        $this->tuning = $data->tuning();
        $this->voyage = $data->voyage();
    }

    /** Same tenth-degree samples as the local pilot. A refit can change the polar. */
    private function closeHauled(Hull $hull): float
    {
        $key = json_encode([$hull->polarTwaDeg, $hull->polarSpeedFactor], \JSON_THROW_ON_ERROR);
        if (isset($this->angles[$key])) {
            return $this->angles[$key];
        }
        $best = 0.0;
        $speed = 0.0;
        for ($i = 0; $i < 900; ++$i) {
            $angle = $i * M_PI / 1800;
            $progress = Sailing::polarFactor($hull, $angle) * cos($angle);
            if ($progress > $speed) {
                $best = $angle;
                $speed = $progress;
            }
        }

        return $this->angles[$key] = $best;
    }

    /**
     * Compare speeds along the bearing in m/s. Keep the direct choice for a blocked tack.
     * An explicit reef limits canvas. With full sail allowed a reef can win in strong wind.
     *
     * @return array{speed: float, direct: string, tack: ?float, canvas: string}
     */
    public function passage(Hull $hull, float $load, Wind $wind, string $sails, float $bearing, float $distance): array
    {
        $voyage = $this->voyage;
        $angle = Sailing::trueWindAngle($bearing, $wind->fromRad());
        $close = $this->closeHauled($hull);
        $direct = Sailing::rowingTarget($hull, $load);
        $drive = 'furled';
        $boat = 0.0;
        $canvas = $sails;
        $plans = 'full' === $sails ? ['full', 'reefed'] : [$sails];
        foreach ($plans as $plan) {
            $speed = static fn (float $a): float => Sailing::passageTarget($hull, $voyage, $load, $wind->speedMs(), $wind->sea, $plan, Sailing::polarFactor($hull, $a));
            $straight = $speed($angle);
            if ($straight > $direct) {
                $direct = $straight;
                $drive = $plan;
            }
            if ($distance >= self::REJOIN_M && $angle < $close) {
                $hauled = $speed($close);
                if ($hauled > $boat) {
                    $boat = $hauled;
                    $canvas = $plan;
                }
            }
        }
        $progress = 0.0;
        if ($boat > $direct) {
            $madeGood = $boat * cos($close) / cos($angle);
            $turn = 2 * $close / Sailing::cruisingYawRate($hull, $load);
            $loss = $turn * $boat * $voyage->groundScale / min($distance, 2 * $this->tuning->tackHalfWidthM);
            $progress = $madeGood / (1 + $loss);
        }

        return ['speed' => max($direct, $progress), 'direct' => $drive, 'tack' => $progress > $direct ? $close : null, 'canvas' => $canvas];
    }

    public function order(VoyageCourse $course, int $index, Pose $p, Hull $hull, Wind $wind, bool $channel): Intent
    {
        $wp = $course->waypoints[$index];
        $dx = $wp['x'] - $p->x;
        $dz = $wp['z'] - $p->z;
        $bearing = atan2($dx, $dz);
        $helm = static fn (float $heading, string $sails): Intent => new Intent(0, round(rad2deg(Sailing::wrap($heading)), 4), $sails, 'furled' === $sails);
        // A departure can swing through a bank beside the leg, even when the
        // bearing itself is clear. Line up before gathering way. Inside a
        // channel Planner already pivots on opposed sweeps at low speed.
        if ($p->v < 0.8 && abs(Sailing::angleDelta($p->h, $bearing)) > deg2rad($this->tuning->channelTurnDeg)) {
            $reach = $this->tuning->channelLookAheadM;
            $bank = $this->data->coastGuard()->clearance($p->x, $p->z, $reach);
            if ($bank < $reach) {
                return new Intent(0, round(rad2deg(Sailing::wrap($bearing)), 4), 'furled', $bank < $this->tuning->channelShoreM);
            }
        }
        if ($channel) {
            return $helm($bearing, 'furled');
        }

        $prev = $course->waypoints[$index - 1] ?? $course->start->toArray();
        $axis = atan2($wp['x'] - $prev['x'], $wp['z'] - $prev['z']);
        $cross = $dz * sin($axis) - $dx * cos($axis);
        $distance = hypot($dx, $dz);
        $load = $course->loadPermille / 1000;
        $passage = $this->passage($hull, $load, $wind, $course->sails, $bearing, $distance);
        $tack = $passage['tack'];
        $direct = $helm($bearing, $passage['direct']);
        $offCourse = abs($cross) >= self::OFF_COURSE_M && $distance > self::REJOIN_M;
        if (null === $tack && !$offCourse) {
            return $direct;
        }

        $coast = $this->data->coastGuard();
        // In clear water skip the extra forecast. The planner still checks the chosen run.
        $margin = $this->tuning->tackOpenWaterM;
        $open = $coast->edgeRoom($p->x, $p->z) >= $margin && $coast->clearance($p->x, $p->z, $margin) >= $margin;
        if (null !== $tack) {
            // Recover the board from the checkpoint. At the corridor limit only turn back in.
            $side = Sailing::angleDelta($wind->fromRad(), $p->h) < 0 ? -1 : 1;
            $sides = abs($cross) >= $this->tuning->tackHalfWidthM ? [$cross > 0 ? -1 : 1] : [$side, -$side];
            foreach ($sides as $sign) {
                $intent = $helm($wind->fromRad() + $sign * $tack, $passage['canvas']);
                if ($open || $this->clearBoard($p, $intent, $hull, $load, $wind, $axis, $wp)) {
                    return $intent;
                }
            }
        }
        if (!$open && $offCourse && !$this->clearBoard($p, $direct, $hull, $load, $wind, $axis, $wp)) {
            return $helm($axis - atan2($cross, self::REJOIN_M), 'furled');
        }

        return $direct;
    }

    /**
     * Steer towards the validated leg, coasting inside the stopping distance.
     * Prefer the smaller turn for each pair of offsets.
     *
     * @return list<Intent>
     */
    public function corrections(Intent $preferred, VoyageCourse $course, int $index, Pose $p, bool $rowing): array
    {
        $orders = [];
        $wp = $course->waypoints[$index];
        $prev = $course->waypoints[$index - 1] ?? $course->start->toArray();
        $axis = atan2($wp['x'] - $prev['x'], $wp['z'] - $prev['z']);
        $dx = $wp['x'] - $p->x;
        $dz = $wp['z'] - $p->z;
        $back = max(0.0, $dx * sin($axis) + $dz * cos($axis) - $this->tuning->channelShoreM);
        $aim = atan2($dx - $back * sin($axis), $dz - $back * cos($axis));
        $side = Sailing::angleDelta($aim, $p->h) < 0 ? -1 : 1;
        foreach ([0, 10, -10, 20, -20, 35, -35, 55, -55, 75, -75] as $offset) {
            $heading = round(rad2deg(Sailing::wrap($aim + deg2rad($offset * $side))), 4);
            if ($preferred->rowing !== $rowing || $preferred->headingDeg !== $heading) {
                $orders[] = new Intent(0, $heading, 'furled', $rowing);
            }
        }

        return $orders;
    }

    /**
     * Check the actual turning arc and next run. Leave room to turn again and a clear
     * path back to the validated leg so a headland cannot separate us from it.
     *
     * @param array{x: float, z: float} $wp
     */
    private function clearBoard(Pose $p, Intent $intent, Hull $hull, float $load, Wind $wind, float $axis, array $wp): bool
    {
        $planner = $this->planner ??= $this->data->planner();
        $ms = $this->tuning->voyageStepMs;
        $path = $planner->plan(0, $p, $intent, $hull, $load, $wind, $ms);
        if ($path->endMs < $ms) {
            return false;
        }
        $end = $path->evaluate($ms);
        $coast = $this->data->coastGuard();
        $margin = $this->tuning->channelShoreM;
        if ($coast->edgeRoom($end->x, $end->z) < $margin || $coast->clearance($end->x, $end->z, $margin) < $margin) {
            return false;
        }
        $dx = $wp['x'] - $end->x;
        $dz = $wp['z'] - $end->z;
        $back = max(0.0, $dx * sin($axis) + $dz * cos($axis) - self::REJOIN_M);
        $dx -= $back * sin($axis);
        $dz -= $back * cos($axis);
        $length = hypot($dx, $dz);
        if ($length > $this->tuning->tackOpenWaterM) {
            return false;
        }
        $steps = (int) ceil($length / $margin);
        // Clearance can fall by at most half a sample interval between probes.
        $need = $hull->shoreClearanceM + $margin / 2;
        for ($i = 1; $i <= $steps; ++$i) {
            if ($coast->clearance($end->x + $dx * $i / $steps, $end->z + $dz * $i / $steps, $need) < $need) {
                return false;
            }
        }

        return true;
    }
}
