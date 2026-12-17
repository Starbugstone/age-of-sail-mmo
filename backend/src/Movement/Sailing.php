<?php

declare(strict_types=1);

namespace App\Movement;

/**
 * Pure sailing physics ported from frontend/packages/sailing-model/src/model.ts and turning.ts
 * (and tools/sailing/deep-water.php). Angles are radians clockwise from north.
 */
final class Sailing
{
    public const MS_PER_KNOT = 1852 / 3600;

    private const SAIL_POWER = ['furled' => 0.0, 'reefed' => 0.6, 'full' => 1.0];

    private function __construct()
    {
    }

    public static function wrap(float $h): float
    {
        $tau = 2 * M_PI;

        return fmod(fmod($h, $tau) + $tau, $tau);
    }

    /** Signed shortest turn from $from to $to, in (−π, π]. */
    public static function angleDelta(float $from, float $to): float
    {
        $angle = fmod($to - $from, 2 * M_PI);
        if ($angle < 0) {
            $angle += 2 * M_PI;
        }

        return $angle > M_PI ? $angle - 2 * M_PI : $angle;
    }

    public static function clamp(float $value, float $min, float $max): float
    {
        return max($min, min($max, $value));
    }

    public static function smoothWeight(float $value): float
    {
        $u = self::clamp($value, 0.0, 1.0);

        return $u * $u * (3 - 2 * $u);
    }

    /** Interpolated polar speed factor for a true wind angle (0 = head to wind, π = dead downwind). */
    public static function polarFactor(Hull $hull, float $twaRad): float
    {
        $deg = abs($twaRad * 180 / M_PI);
        $angles = $hull->polarTwaDeg;
        $factors = $hull->polarSpeedFactor;
        for ($i = 1, $n = \count($angles); $i < $n; ++$i) {
            $a = $angles[$i - 1];
            $b = $angles[$i];
            if ($deg <= $b) {
                $t = ($deg - $a) / (0.0 !== $b - $a ? $b - $a : 1.0);

                return $factors[$i - 1] + ($factors[$i] - $factors[$i - 1]) * $t;
            }
        }

        return [] === $factors ? 0.0 : $factors[\count($factors) - 1];
    }

    /** True wind angle off the bow, 0..π. */
    public static function trueWindAngle(float $headingRad, float $windFromRad): float
    {
        return abs(self::angleDelta($headingRad, $windFromRad));
    }

    public static function massRatio(Hull $hull, float $loadFraction): float
    {
        return 1 + self::clamp($loadFraction, 0.0, 1.0) * $hull->cargoCapacityKg / $hull->massEmptyKg;
    }

    public static function inertia(float $massRatio): float
    {
        return 1 + 0.65 * ($massRatio - 1);
    }

    /** Port of sailingWindMs in model.ts: real light air lifted to a floor that fades out by the full-wind speed. */
    public static function sailingWindMs(Voyage $voyage, float $realMs): float
    {
        $real = max(0.0, $realMs);

        return $real >= $voyage->sailingWindFullMs
            ? $real
            : $voyage->sailingWindFloorMs + (1 - $voyage->sailingWindFloorMs / $voyage->sailingWindFullMs) * $real;
    }

    /** Deep-water equilibrium speed (m/s) for the given polar factor. */
    public static function passageTarget(Hull $hull, Voyage $voyage, float $loadFraction, float $windMs, string $sea, string $sails, float $polar): float
    {
        $gale = self::smoothWeight(($windMs - 12) / 10);
        $efficiency = 'full' === $sails ? 1 - 0.48 * $gale : 1 - 0.12 * $gale;
        $seaFactor = $voyage->passageSpeedFactor[$sea] ?? throw new \InvalidArgumentException(\sprintf('Unknown sea state "%s".', $sea));
        $power = self::SAIL_POWER[$sails] ?? throw new \InvalidArgumentException(\sprintf('Unknown sail setting "%s".', $sails));

        return $seaFactor * $efficiency * min($hull->maxSpeedMs, $polar * self::sailingWindMs($voyage, $windMs) * $power) / self::massRatio($hull, $loadFraction) ** 0.22;
    }

    public static function rowingTarget(Hull $hull, float $loadFraction): float
    {
        return $hull->rowingSpeedMs / self::massRatio($hull, $loadFraction) ** 0.22;
    }

    public static function responseTimeSec(Hull $hull, Voyage $voyage, float $inertia, string $sails, bool $slowing): float
    {
        $coast = $hull->coastTimeSec * ('furled' === $sails ? $voyage->furledCoastFactor : 1.0);

        return ($slowing ? $coast : $hull->accelTimeSec) * $inertia;
    }

    public static function cruisingYawRate(Hull $hull, float $loadFraction): float
    {
        return $hull->maxYawRateRadS / (1 + 0.27 * $loadFraction);
    }

    /** World metres per metre of water travel: reserve tight turns for manoeuvring at low speed. */
    public static function travelScale(Voyage $voyage, float $yawRate, float $cruisingYaw, float $way): float
    {
        $turn = (1 - $way) * self::smoothWeight(abs($yawRate) / $cruisingYaw);

        return $voyage->groundScale + $turn * ($voyage->hardTurnScale - $voyage->groundScale);
    }
}
