<?php

declare(strict_types=1);

namespace App\Weather;

/** Loads shared/data/world/weather-regions.json once per process. */
final class WeatherRegions
{
    private ?RegionCatalogue $catalogue = null;

    public function __construct(private readonly string $sharedDataDir)
    {
    }

    public function catalogue(): RegionCatalogue
    {
        if (null === $this->catalogue) {
            $path = $this->sharedDataDir.'/world/weather-regions.json';
            $json = @file_get_contents($path);
            if (false === $json) {
                throw new \RuntimeException(\sprintf('Cannot read %s.', $path));
            }
            $this->catalogue = RegionCatalogue::fromArray(json_decode($json, true, 32, \JSON_THROW_ON_ERROR));
        }

        return $this->catalogue;
    }
}
