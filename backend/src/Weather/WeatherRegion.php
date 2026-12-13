<?php

declare(strict_types=1);

namespace App\Weather;

/** A weather region: a sea cell or a named harbour, with the point sent to the provider. */
final class WeatherRegion
{
    public function __construct(
        public readonly string $id,
        /** "cell", "port" or "point" */
        public readonly string $kind,
        public readonly float $lat,
        public readonly float $lon,
        public readonly string $timeZone,
        public readonly ?string $name = null,
    ) {
    }
}
