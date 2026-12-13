<?php

declare(strict_types=1);

namespace App\Weather;

/**
 * Validated regional wind in the units of docs/wind-physics.md#2: the bearing the wind blows
 * FROM, clockwise from true north, and sustained speed in m/s capped at the gameplay limit.
 * Gusts stay separate: they are reported values for display, not the gust multiplier of
 * wind-physics.md#10, and no gameplay rule reads them.
 */
final class WindObservation
{
    private function __construct(
        /** [0, 360), or null for a calm reported without a bearing */
        public readonly ?float $fromDeg,
        public readonly float $speedMs,
        /** Reported gust above the sustained speed, or null */
        public readonly ?float $gustMs,
        /** True when the reported sustained speed was above the cap */
        public readonly bool $capped,
    ) {
    }

    /**
     * @throws InvalidObservation when speed is missing, negative or not finite, the bearing is
     *                            outside [0, 360], or a nonzero wind has no bearing
     */
    public static function normalise(?float $fromDeg, ?float $speed, SpeedUnit $unit, ?float $gust, float $capMs): self
    {
        if (null === $speed) {
            throw new InvalidObservation('missing_speed', 'The observation has no wind speed.');
        }
        if (!is_finite($speed) || $speed < 0) {
            throw new InvalidObservation('invalid_speed', 'The wind speed is negative or not a number.');
        }
        if (null !== $fromDeg && (!is_finite($fromDeg) || $fromDeg < 0 || $fromDeg > 360)) {
            throw new InvalidObservation('invalid_bearing', 'The wind bearing is outside 0 to 360 degrees.');
        }
        if (null !== $gust && (!is_finite($gust) || $gust < 0)) {
            throw new InvalidObservation('invalid_gust', 'The gust speed is negative or not a number.');
        }
        $speedMs = $unit->toMs($speed);
        if ($speedMs > 0 && null === $fromDeg) {
            throw new InvalidObservation('missing_bearing', 'A nonzero wind has no bearing.');
        }
        $gustMs = null === $gust ? null : $unit->toMs($gust);

        return new self(
            null === $fromDeg ? null : fmod($fromDeg, 360.0),
            min($speedMs, $capMs),
            null !== $gustMs && $gustMs > $speedMs ? $gustMs : null,
            $speedMs > $capMs,
        );
    }

    public static function fromStored(?float $fromDeg, float $speedMs, ?float $gustMs): self
    {
        return new self($fromDeg, $speedMs, $gustMs, false);
    }

    /** Radians clockwise from north in [0, 2π), or null for a calm without a bearing. */
    public function fromRad(): ?float
    {
        return null === $this->fromDeg ? null : deg2rad($this->fromDeg);
    }

    public function beaufort(): int
    {
        return Beaufort::force($this->speedMs);
    }
}
