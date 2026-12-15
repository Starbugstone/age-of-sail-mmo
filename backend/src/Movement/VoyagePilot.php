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
     * Metres per second along the bearing. A pair of tacks covers more water than
     * the straight run. Allow time to turn through the wind at each end of a board.
     *
     * @return array{speed: float, tack: ?float}
     */
    public function passage(Hull $hull, float $load, Wind $wind, string $sails, float $bearing, bool $roomToTack): array
    {
        $voyage = $this->voyage;
        $speed = static fn (float $angle): float => Sailing::passageTarget($hull, $voyage, $load, $wind->speedMs(), $wind->sea, $sails, Sailing::polarFactor($hull, $angle));
        $angle = Sailing::trueWindAngle($bearing, $wind->fromRad());
        $direct = $speed($angle);
        $row = Sailing::rowingTarget($hull, $load);
        if ($direct >= $row || !$roomToTack) {
            return ['speed' => max($direct, $row), 'tack' => null];
        }
        $close = $this->closeHauled($hull);
        if ($angle >= $close) {
            return ['speed' => $row, 'tack' => null];
        }
        $boat = $speed($close);
        $madeGood = $boat * cos($close) / cos($angle);
        $turn = 2 * $close / Sailing::cruisingYawRate($hull, $load);
        $loss = $turn * $boat * $voyage->groundScale / (2 * $this->tuning->tackHalfWidthM);
        $progress = $madeGood / (1 + $loss);

        return ['speed' => max($row, $progress), 'tack' => $progress > $row ? $close : null];
    }

    public function order(VoyageCourse $course, int $index, Pose $p, Hull $hull, Wind $wind, bool $channel): Intent
    {
        $wp = $course->waypoints[$index];
        $dx = $wp['x'] - $p->x;
        $dz = $wp['z'] - $p->z;
        $bearing = atan2($dx, $dz);
        $helm = static fn (float $heading, bool $row): Intent => new Intent(0, round(rad2deg(Sailing::wrap($heading)), 4), $row ? 'furled' : $course->sails, $row);
        if ($channel) {
            return $helm($bearing, true);
        }

        $prev = $course->waypoints[$index - 1] ?? $course->start->toArray();
        $east = $wp['x'] - $prev['x'];
        $north = $wp['z'] - $prev['z'];
        $axis = atan2($east, $north);
        $cross = $dz * sin($axis) - $dx * cos($axis);
        $distance = hypot($dx, $dz);
        $load = $course->loadPermille / 1000;
        $roomToTack = $distance >= self::REJOIN_M && hypot($east, $north) >= $this->tuning->tackOpenWaterM;
        $passage = $this->passage($hull, $load, $wind, $course->sails, $bearing, $roomToTack);
        $tack = $passage['tack'];
        $row = $passage['speed'] <= Sailing::rowingTarget($hull, $load);
        $offCourse = abs($cross) >= self::OFF_COURSE_M;
        if (null === $tack && !$offCourse) {
            return $helm($bearing, $row);
        }
        $coast = $this->data->coastGuard();
        $margin = $this->tuning->tackOpenWaterM;
        $open = $coast->edgeRoom($p->x, $p->z) >= $margin && $coast->clearance($p->x, $p->z, $margin) >= $margin;
        if (!$open && $offCourse && $distance > self::REJOIN_M) {
            // Return to the validated leg before the next bank, not to the distant
            // waypoint across a potentially intervening headland.
            return $helm($axis - atan2($cross, self::REJOIN_M), true);
        }
        if (!$open || null === $tack) {
            return $helm($bearing, null !== $tack || $row);
        }
        // The current bow and cross-track distance are sufficient to recover the
        // board from any checkpoint, including after leaving the game.
        $side = Sailing::angleDelta($wind->fromRad(), $p->h) < 0 ? -1 : 1;
        if (abs($cross) >= $this->tuning->tackHalfWidthM) {
            $side = $cross > 0 ? -1 : 1;
        }

        return $helm($wind->fromRad() + $side * $tack, false);
    }
}
