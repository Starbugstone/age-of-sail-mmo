<?php

declare(strict_types=1);

namespace App\Weather;

/**
 * Shared tuning from shared/data/world/weather-regions.json "rules": the gameplay wind cap, the
 * sustained-wind thresholds of each sea state preset and the fallback preset.
 */
final class WeatherRules
{
    public function __construct(
        public readonly float $gameplayWindCapMs,
        public readonly float $breezeMinMs,
        public readonly float $roughMinMs,
        public readonly float $stormMinMs,
        public readonly float $fallbackFromDeg,
        public readonly float $fallbackSpeedMs,
        public readonly float $cellSizeDeg,
    ) {
        if (!($gameplayWindCapMs > 0 && 0 < $breezeMinMs && $breezeMinMs < $roughMinMs && $roughMinMs < $stormMinMs && $cellSizeDeg > 0)) {
            throw new \InvalidArgumentException('Weather rules need a positive cap and cell size and increasing sea state thresholds.');
        }
    }

    public function seaStateFor(float $sustainedMs): SeaState
    {
        return match (true) {
            $sustainedMs >= $this->stormMinMs => SeaState::Storm,
            $sustainedMs >= $this->roughMinMs => SeaState::Rough,
            $sustainedMs >= $this->breezeMinMs => SeaState::Breeze,
            default => SeaState::Calm,
        };
    }

    public function fallbackWind(): WindObservation
    {
        return WindObservation::normalise($this->fallbackFromDeg, $this->fallbackSpeedMs, SpeedUnit::MetresPerSecond, null, $this->gameplayWindCapMs);
    }
}
