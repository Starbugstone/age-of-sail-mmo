<?php

declare(strict_types=1);

namespace App\Weather;

/**
 * NOAA solar position and sunrise/sunset (gml.noaa.gov/grad/solcalc, after Meeus). A port of
 * tools/weather/solar.mjs, held to it by shared/data/ocean/solar-parity.json. Longitude is
 * positive east; all times are UTC milliseconds.
 */
final class Solar
{
    private const MS_PER_DAY = 86_400_000;
    private const UNIX_EPOCH_JD = 2440587.5;
    /** Geometric zenith of the upper limb at sunrise and sunset, including standard refraction */
    private const SUNRISE_ZENITH_DEG = 90.833;

    /** Sunrise, sunset and solar noon for a calendar date (Y-m-d, the UTC day) at a point. */
    public static function sunTimes(string $date, float $latDeg, float $lonDeg): SunTimes
    {
        $day = \DateTimeImmutable::createFromFormat('!Y-m-d', $date, new \DateTimeZone('UTC'));
        if (false === $day || $day->format('Y-m-d') !== $date) {
            throw new \InvalidArgumentException(\sprintf('Bad date "%s".', $date));
        }
        $midnightMs = $day->getTimestamp() * 1000;
        $dayJd = self::julianDay($midnightMs);
        $toMs = static fn (float $minutes): int => (int) round($midnightMs + $minutes * 60_000);
        $solarNoonMs = $toMs(self::solarNoonMinutes($dayJd, $lonDeg));
        $rise = self::riseSet(true, $dayJd, $latDeg, $lonDeg);
        $set = self::riseSet(false, $dayJd, $latDeg, $lonDeg);
        if (\is_string($rise) || \is_string($set)) {
            return new SunTimes(null, null, $solarNoonMs, \is_string($rise) ? $rise : (string) $set);
        }

        return new SunTimes($toMs($rise), $toMs($set), $solarNoonMs, null);
    }

    /** Apparent solar elevation in degrees, with NOAA's refraction correction. */
    public static function elevationDeg(int $utcMs, float $latDeg, float $lonDeg): float
    {
        $t = self::century(self::julianDay($utcMs));
        $eqTime = self::equationOfTime($t);
        $decl = deg2rad(self::declination($t));
        $trueSolarTime = self::trueSolarMinutes($utcMs, $eqTime, $lonDeg);
        $hourAngle = $trueSolarTime / 4 - 180;
        if ($hourAngle < -180) {
            $hourAngle += 360;
        }
        $lat = deg2rad($latDeg);
        $cosZenith = sin($lat) * sin($decl) + cos($lat) * cos($decl) * cos(deg2rad($hourAngle));
        $elevation = 90 - rad2deg(acos(max(-1.0, min(1.0, $cosZenith))));

        return $elevation + self::refractionDeg($elevation);
    }

    /** Apparent local solar hour, 0 to 24. */
    public static function hour(int $utcMs, float $lonDeg): float
    {
        return self::trueSolarMinutes($utcMs, self::equationOfTime(self::century(self::julianDay($utcMs))), $lonDeg) / 60;
    }

    private static function trueSolarMinutes(int $utcMs, float $equationOfTime, float $lonDeg): float
    {
        $minutesOfDay = ((($utcMs % self::MS_PER_DAY) + self::MS_PER_DAY) % self::MS_PER_DAY) / 60_000;
        $minutes = fmod($minutesOfDay + $equationOfTime + 4 * $lonDeg, 1440.0);

        return $minutes < 0 ? $minutes + 1440 : $minutes;
    }

    private static function julianDay(int|float $utcMs): float
    {
        return $utcMs / self::MS_PER_DAY + self::UNIX_EPOCH_JD;
    }

    private static function century(float $jd): float
    {
        return ($jd - 2451545.0) / 36525.0;
    }

    private static function geomMeanLongSun(float $t): float
    {
        $l0 = fmod(280.46646 + $t * (36000.76983 + $t * 0.0003032), 360.0);

        return $l0 < 0 ? $l0 + 360 : $l0;
    }

    private static function geomMeanAnomalySun(float $t): float
    {
        return 357.52911 + $t * (35999.05029 - 0.0001537 * $t);
    }

    private static function eccentricityEarthOrbit(float $t): float
    {
        return 0.016708634 - $t * (0.000042037 + 0.0000001267 * $t);
    }

    private static function sunEqOfCenter(float $t): float
    {
        $m = deg2rad(self::geomMeanAnomalySun($t));

        return sin($m) * (1.914602 - $t * (0.004817 + 0.000014 * $t))
            + sin(2 * $m) * (0.019993 - 0.000101 * $t)
            + sin(3 * $m) * 0.000289;
    }

    private static function sunApparentLong(float $t): float
    {
        $trueLong = self::geomMeanLongSun($t) + self::sunEqOfCenter($t);
        $omega = 125.04 - 1934.136 * $t;

        return $trueLong - 0.00569 - 0.00478 * sin(deg2rad($omega));
    }

    private static function obliquityCorrection(float $t): float
    {
        $seconds = 21.448 - $t * (46.815 + $t * (0.00059 - $t * 0.001813));
        $e0 = 23 + (26 + $seconds / 60) / 60;
        $omega = 125.04 - 1934.136 * $t;

        return $e0 + 0.00256 * cos(deg2rad($omega));
    }

    private static function declination(float $t): float
    {
        return rad2deg(asin(sin(deg2rad(self::obliquityCorrection($t))) * sin(deg2rad(self::sunApparentLong($t)))));
    }

    /** Minutes of time. */
    private static function equationOfTime(float $t): float
    {
        $epsilon = self::obliquityCorrection($t);
        $l0 = deg2rad(self::geomMeanLongSun($t));
        $e = self::eccentricityEarthOrbit($t);
        $m = deg2rad(self::geomMeanAnomalySun($t));
        $y = tan(deg2rad($epsilon) / 2);
        $y *= $y;
        $eTime = $y * sin(2 * $l0)
            - 2 * $e * sin($m)
            + 4 * $e * $y * sin($m) * cos(2 * $l0)
            - 0.5 * $y * $y * sin(4 * $l0)
            - 1.25 * $e * $e * sin(2 * $m);

        return rad2deg($eTime) * 4;
    }

    /** Minutes after 00:00 UTC of the day of $jd, or "day"/"night" when the sun does not cross the horizon. */
    private static function riseSetMinutes(bool $rise, float $jd, float $latDeg, float $lonDeg): float|string
    {
        $t = self::century($jd);
        $lat = deg2rad($latDeg);
        $decl = deg2rad(self::declination($t));
        $cosHa = cos(deg2rad(self::SUNRISE_ZENITH_DEG)) / (cos($lat) * cos($decl)) - tan($lat) * tan($decl);
        if ($cosHa > 1) {
            return 'night';
        }
        if ($cosHa < -1) {
            return 'day';
        }
        $ha = rad2deg(acos($cosHa)) * ($rise ? 1 : -1);

        return 720 - 4 * ($lonDeg + $ha) - self::equationOfTime($t);
    }

    private static function riseSet(bool $rise, float $dayJd, float $latDeg, float $lonDeg): float|string
    {
        $first = self::riseSetMinutes($rise, $dayJd, $latDeg, $lonDeg);
        if (\is_string($first)) {
            return $first;
        }

        // One refinement at the estimated instant, as NOAA does.
        return self::riseSetMinutes($rise, $dayJd + $first / 1440, $latDeg, $lonDeg);
    }

    private static function solarNoonMinutes(float $dayJd, float $lonDeg): float
    {
        $first = 720 - 4 * $lonDeg - self::equationOfTime(self::century($dayJd - $lonDeg / 360));

        return 720 - 4 * $lonDeg - self::equationOfTime(self::century($dayJd + $first / 1440));
    }

    private static function refractionDeg(float $elevation): float
    {
        if ($elevation > 85) {
            return 0.0;
        }
        $te = tan(deg2rad($elevation));
        if ($elevation > 5) {
            $arcsec = 58.1 / $te - 0.07 / $te ** 3 + 0.000086 / $te ** 5;
        } elseif ($elevation > -0.575) {
            $arcsec = 1735 + $elevation * (-518.2 + $elevation * (103.4 + $elevation * (-12.79 + $elevation * 0.711)));
        } else {
            $arcsec = -20.774 / $te;
        }

        return $arcsec / 3600;
    }
}
