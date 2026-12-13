<?php

declare(strict_types=1);

namespace App\Weather;

use Symfony\Component\DependencyInjection\Attribute\Autowire;

/**
 * Read side for consumers such as the movement planner (docs/weather-service.md#consuming-it).
 * One indexed query per call and pure daylight maths; it never calls a weather provider.
 */
final class RegionalWeather
{
    public function __construct(
        private readonly WeatherRegions $regions,
        private readonly WeatherStore $store,
        #[Autowire('%app.weather.stale_grace_ms%')]
        private readonly int $staleGraceMs,
    ) {
    }

    /**
     * The region's weather in effect at $nowMs: the newest published revision whose effective
     * time is not after $nowMs. The answer for a past instant never changes once read, because
     * a new revision always takes effect after the previous one and no earlier than its publish
     * time. Sunrise and sunset are those of the region's local calendar day at $nowMs.
     */
    public function snapshotAt(string $regionId, int $nowMs): WeatherSnapshot
    {
        $catalogue = $this->regions->catalogue();
        $region = $catalogue->region($regionId);
        $localDate = (new \DateTimeImmutable('@'.(int) floor($nowMs / 1000)))
            ->setTimezone(new \DateTimeZone($region->timeZone))
            ->format('Y-m-d');
        $sun = Solar::sunTimes($localDate, $region->lat, $region->lon);

        $row = $this->store->snapshotAt($regionId, $nowMs);
        if (null === $row) {
            $wind = $catalogue->rules->fallbackWind();

            return new WeatherSnapshot(
                $regionId, 0, $wind->fromRad(), $wind->speedMs, null, $catalogue->rules->seaStateFor($wind->speedMs),
                0, $nowMs, true, $sun->sunriseMs, $sun->sunsetMs, $region->timeZone, 'fallback', null, null, null,
            );
        }
        $wind = WindObservation::fromStored($row['wind_from_deg'], $row['wind_speed_ms'], $row['gust_ms']);

        return new WeatherSnapshot(
            $regionId,
            $row['revision'],
            $wind->fromRad(),
            $wind->speedMs,
            $wind->gustMs,
            SeaState::from($row['sea_state']),
            $row['effective_at_ms'],
            $row['next_refresh_due_ms'],
            $row['stale'] || $nowMs > $row['next_refresh_due_ms'] + $this->staleGraceMs,
            $sun->sunriseMs,
            $sun->sunsetMs,
            $region->timeZone,
            $row['source'],
            $row['observed_at_ms'],
            $row['cloud_cover'],
            $row['precipitation_mm'],
        );
    }

    /** The weather region for a position in a game scene, e.g. "sea:lab-region". */
    public function regionForScene(string $sceneId, float $x, float $z): string
    {
        return $this->regions->catalogue()->regionForScene($sceneId, $x, $z);
    }
}
