<?php

declare(strict_types=1);

namespace App\Movement;

use App\Weather\RegionalWeather;
use App\Weather\WeatherHistory;
use Symfony\Component\DependencyInjection\Attribute\Autowire;

/**
 * The wind a new plan starts with (docs/movement-sync.md#planner-server). MOVEMENT_WIND picks
 * the source: "forecast" (default) plays the lab's scripted step forecast through WindClock;
 * "regional" reads the published regional weather (docs/weather-service.md#consuming-it).
 * Plans keep their start wind until they end, so neither source cuts a plan.
 */
final class MovementWind
{
    public const FORECAST = 'forecast';
    public const REGIONAL = 'regional';

    public function __construct(
        private readonly MovementData $data,
        private readonly RegionalWeather $weather,
        #[Autowire('%env(MOVEMENT_WIND)%')]
        private readonly string $source = self::FORECAST,
    ) {
        if (!\in_array($source, [self::FORECAST, self::REGIONAL], true)) {
            throw new \InvalidArgumentException(\sprintf('MOVEMENT_WIND "%s" is not forecast or regional.', $source));
        }
    }

    /** Station reads shared by many past samples of one request (voyage evaluation). */
    public function history(int $horizonMs): WeatherHistory
    {
        return $this->weather->history($horizonMs);
    }

    public function at(string $sceneId, float $x, float $z, int $nowMs, ?WeatherHistory $history = null): Wind
    {
        if (self::FORECAST === $this->source && !$this->weather->usesRegionalWeather($sceneId)) {
            return $this->data->windClock()->at($nowMs);
        }
        $snapshot = $this->weather->atPosition($sceneId, $x, $z, $nowMs, $history);

        // Rounded so the stored plan and its JSON carry short, identical values.
        return new Wind(
            $snapshot->revision,
            fmod(round($snapshot->fromDeg() ?? 0.0, 1), 360.0),
            round($snapshot->speedMs / Sailing::MS_PER_KNOT, 2),
            $snapshot->seaState->value,
            $snapshot->nextRefreshDueMs,
            $snapshot->source,
            $snapshot->stale,
            null === $snapshot->cloudCover ? null : round(max(0.0, min(1.0, $snapshot->cloudCover)), 2),
            null === $snapshot->precipitationMm ? null : round(max(0.0, $snapshot->precipitationMm), 1),
        );
    }
}
