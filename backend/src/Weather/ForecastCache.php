<?php

declare(strict_types=1);

namespace App\Weather;

/**
 * Stores the last provider answer per coordinate, so a provider that publishes a whole forecast
 * per point (MET Norway) is asked again only when its cache rules allow. Only the weather
 * refresh writes it, under the refresh lock.
 */
interface ForecastCache
{
    /**
     * @param list<string> $keys
     *
     * @return array<string, CachedForecast> keyed by coordinate key; missing keys are absent
     */
    public function load(string $provider, array $keys): array;

    public function save(string $provider, CachedForecast $forecast): void;
}
