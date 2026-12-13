<?php

declare(strict_types=1);

namespace App\Movement;

use App\Weather\RegionalWeather;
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

    public function at(string $sceneId, float $x, float $z, int $nowMs): Wind
    {
        if (self::FORECAST === $this->source && !$this->weather->usesRegionalWeather($sceneId)) {
            return $this->data->windClock()->at($nowMs);
        }
        $snapshot = $this->weather->atPosition($sceneId, $x, $z, $nowMs);

        // Rounded so the stored plan and its JSON carry short, identical values.
        return new Wind(
            $snapshot->revision,
            fmod(round($snapshot->fromDeg() ?? 0.0, 1), 360.0),
            round($snapshot->speedMs / Sailing::MS_PER_KNOT, 2),
            $snapshot->seaState->value,
            $snapshot->nextRefreshDueMs,
            $snapshot->source,
            $snapshot->stale,
        );
    }
}
