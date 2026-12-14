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

    public function usesRegionalWeather(string $sceneId): bool
    {
        return $this->regions->usesRegionalWeather($sceneId);
    }

    /** Memoised reads for many past instants of one request (voyage evaluation). */
    public function history(int $horizonMs): WeatherHistory
    {
        return new WeatherHistory($this->store, $horizonMs);
    }

    /**
     * New sailing plans and the world chart sample the same field. $reads answers the
     * station reads as the store would, from fewer queries.
     */
    public function atPosition(string $sceneId, float $x, float $z, int $nowMs, ?WeatherHistory $reads = null): WeatherSnapshot
    {
        $catalogue = $this->regions->catalogue();
        $position = $catalogue->position($sceneId, $x, $z);
        if (\is_string($position)) {
            return $this->snapshotAt($position, $nowMs);
        }
        [$lat, $lon] = $position;
        $weights = $catalogue->weights($lat, $lon);
        $id = array_key_first($weights) ?? throw new \LogicException('Missing weather stations.');
        $history = null === $reads ? $this->store->neighbourhood(array_keys($weights), $nowMs) : $reads->neighbourhood(array_keys($weights), $nowMs);
        $zone = $catalogue->region($id)->timeZone;
        $day = (new \DateTimeImmutable('@'.intdiv($nowMs, 1000)))->setTimezone(new \DateTimeZone($zone))->format('Y-m-d');
        $sun = Solar::sunTimes($day, $lat, $lon);
        $fallback = $catalogue->rules->fallbackWind();
        $east = $north = 0.0;
        $sums = $totals = ['gust_ms' => 0.0, 'cloud_cover' => 0.0, 'precipitation_mm' => 0.0];
        $stale = false;
        $source = 'fallback';
        $observed = null;
        $latest = $history[$id][0] ?? null;
        foreach ($weights as $key => $weight) {
            $rows = $history[$key] ?? [];
            // Ease onto each publication for five minutes. Earlier plans
            // keep their accepted wind, including through a reconnect.
            $t = isset($rows[1]) ? min(1.0, ($nowMs - $rows[0]['effective_at_ms']) / 300_000) : 1.0;
            $t = $t * $t * (3 - 2 * $t);
            foreach ([$t, 1 - $t] as $i => $share) {
                $w = $weight * $share;
                if ($w <= 0) {
                    continue;
                }
                $row = $rows[$i] ?? null;
                $angle = deg2rad($row['wind_from_deg'] ?? $fallback->fromDeg ?? 0.0);
                $speed = $row['wind_speed_ms'] ?? $fallback->speedMs;
                $east += $w * sin($angle) * $speed;
                $north += $w * cos($angle) * $speed;
                $stale = $stale || null === $row || $row['stale'] || $nowMs > $row['next_refresh_due_ms'] + $this->staleGraceMs;
                if (null === $row || 'fallback' === $row['source']) {
                    continue;
                }
                $source = $row['source'];
                $observed ??= $row['observed_at_ms'];
                foreach ($sums as $field => $sum) {
                    if (null !== $row[$field]) {
                        $sums[$field] += $w * $row[$field];
                        $totals[$field] += $w;
                    }
                }
            }
        }
        $speed = hypot($east, $north);
        $average = static fn (string $field): ?float => $totals[$field] > 0 ? $sums[$field] / $totals[$field] : null;
        $gust = $average('gust_ms');

        return new WeatherSnapshot(
            $id, $latest['revision'] ?? 0, $speed < 1e-8 ? null : fmod(atan2($east, $north) + 2 * M_PI, 2 * M_PI),
            $speed < 1e-8 ? 0.0 : $speed, null !== $gust && $gust > $speed ? $gust : null, $catalogue->rules->seaStateFor($speed),
            $latest['effective_at_ms'] ?? 0, $latest['next_refresh_due_ms'] ?? $nowMs, $stale, $sun->sunriseMs, $sun->sunsetMs, $zone,
            $source, $observed, $average('cloud_cover'), $average('precipitation_mm'),
        );
    }

    /** The weather region for a position in a game scene, e.g. "sea:lab-region". */
    public function regionForScene(string $sceneId, float $x, float $z): string
    {
        return $this->regions->catalogue()->regionForScene($sceneId, $x, $z);
    }
}
