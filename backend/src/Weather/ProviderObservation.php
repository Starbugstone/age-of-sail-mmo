<?php

declare(strict_types=1);

namespace App\Weather;

/**
 * Current conditions at one point as a provider reported them, before the domain checks of
 * WindObservation::normalise() and the observation-time window. Speeds are in $speedUnit.
 */
final class ProviderObservation
{
    public function __construct(
        public readonly int $observedAtMs,
        public readonly ?float $windFromDeg,
        public readonly ?float $windSpeed,
        public readonly ?float $gustSpeed,
        public readonly SpeedUnit $speedUnit,
        /** 0 to 1, or null */
        public readonly ?float $cloudCover = null,
        /** Millimetres over the provider's interval, or null */
        public readonly ?float $precipitationMm = null,
    ) {
    }
}
