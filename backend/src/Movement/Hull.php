<?php

declare(strict_types=1);

namespace App\Movement;

/** The fields of a shared/data/ships/*.json hull that horizontal movement reads. */
final class Hull
{
    /**
     * @param list<float> $polarTwaDeg
     * @param list<float> $polarSpeedFactor
     */
    public function __construct(
        public readonly string $id,
        public readonly float $massEmptyKg,
        public readonly float $cargoCapacityKg,
        public readonly float $rowingSpeedMs,
        public readonly float $maxSpeedMs,
        public readonly float $accelTimeSec,
        public readonly float $coastTimeSec,
        public readonly float $maxYawRateRadS,
        public readonly array $polarTwaDeg,
        public readonly array $polarSpeedFactor,
        public readonly float $shoreClearanceM,
        public readonly float $capsuleLengthM,
        public readonly float $capsuleRadiusM,
    ) {
    }
}
