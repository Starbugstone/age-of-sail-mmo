<?php

declare(strict_types=1);

namespace App\Tests\Unit\Weather;

use App\Weather\CachedForecast;
use App\Weather\ForecastCache;

final class InMemoryForecastCache implements ForecastCache
{
    /** @var array<string, array<string, CachedForecast>> */
    public array $entries = [];

    public function load(string $provider, array $keys): array
    {
        return array_intersect_key($this->entries[$provider] ?? [], array_flip($keys));
    }

    public function save(string $provider, CachedForecast $forecast): void
    {
        $this->entries[$provider][$forecast->key] = $forecast;
    }
}
