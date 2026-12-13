<?php

declare(strict_types=1);

namespace App\Weather;

/**
 * A region's weather and daylight at one instant, as RegionalWeather::snapshotAt() reads it.
 * Wind follows docs/wind-physics.md#2: $fromRad is where the wind blows FROM, clockwise from
 * north in [0, 2π); null only for a calm reported without a bearing (treat it as 0 with speed 0).
 * Times are UTC milliseconds. Revision 0 is the fallback preset with no published refresh.
 */
final class WeatherSnapshot
{
    public function __construct(
        public readonly string $regionId,
        public readonly int $revision,
        public readonly ?float $fromRad,
        /** Sustained true wind, capped at the gameplay limit */
        public readonly float $speedMs,
        /** Reported gust above the sustained speed; display only */
        public readonly ?float $gustMs,
        public readonly SeaState $seaState,
        public readonly int $effectiveAtMs,
        /** When the next refresh is expected; a hint, not a boundary */
        public readonly int $nextRefreshDueMs,
        /** True for a repeated old observation, the fallback preset, or a missed refresh */
        public readonly bool $stale,
        public readonly ?int $sunriseMs,
        public readonly ?int $sunsetMs,
        public readonly string $timeZone,
        /** Provider name, or "fallback" */
        public readonly string $source,
        public readonly ?int $observedAtMs,
        public readonly ?float $cloudCover,
        public readonly ?float $precipitationMm,
    ) {
    }

    public function fromDeg(): ?float
    {
        return null === $this->fromRad ? null : rad2deg($this->fromRad);
    }

    public function beaufort(): int
    {
        return Beaufort::force($this->speedMs);
    }

    /**
     * Wire projection for API responses. Field names follow RegionalWeatherSnapshot in
     * frontend/packages/contracts/src/model.ts, plus daylight and freshness.
     *
     * @return array<string, mixed>
     */
    public function toArray(): array
    {
        return [
            'regionId' => $this->regionId,
            'revision' => $this->revision,
            'effectiveAtMs' => $this->effectiveAtMs,
            'nextRefreshDueMs' => $this->nextRefreshDueMs,
            'seaState' => $this->seaState->value,
            'wind' => ['fromRad' => $this->fromRad, 'speedMs' => $this->speedMs],
            'gustMs' => $this->gustMs,
            'beaufort' => $this->beaufort(),
            'stale' => $this->stale,
            'source' => $this->source,
            'attribution' => WeatherAttribution::forSource($this->source),
            'observedAtMs' => $this->observedAtMs,
            'cloudCover' => $this->cloudCover,
            'precipitationMm' => $this->precipitationMm,
            'sunriseMs' => $this->sunriseMs,
            'sunsetMs' => $this->sunsetMs,
            'timeZone' => $this->timeZone,
        ];
    }
}
