<?php

declare(strict_types=1);

namespace App\Weather;

/** UTC milliseconds. On a polar day or night $polar is "day" or "night" and sunrise and sunset are null. */
final class SunTimes
{
    public function __construct(
        public readonly ?int $sunriseMs,
        public readonly ?int $sunsetMs,
        public readonly int $solarNoonMs,
        public readonly ?string $polar,
    ) {
    }
}
