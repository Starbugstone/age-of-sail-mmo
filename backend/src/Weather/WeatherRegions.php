<?php

declare(strict_types=1);

namespace App\Weather;

/** The fixed scenes and geographic charts share the same forecast cache. */
final class WeatherRegions
{
    private ?RegionCatalogue $catalogue = null;
    /** @var array<string, array<mixed>>|null */
    private ?array $charts = null;

    public function __construct(private readonly string $sharedDataDir)
    {
    }

    public function usesRegionalWeather(string $sceneId): bool
    {
        return 'regional' === ($this->charts()[$sceneId]['weather'] ?? null);
    }

    public function catalogue(): RegionCatalogue
    {
        if (null === $this->catalogue) {
            $doc = $this->read('weather-regions.json');
            if (!\is_array($doc['regions'] ?? null) || !\is_array($doc['scenes'] ?? null)) {
                throw new \RuntimeException('Invalid weather regions.');
            }
            foreach ($this->charts() as $sceneId => $chart) {
                $doc['regions'] = array_merge($doc['regions'], $this->read(substr($sceneId, 4).'/weather.json'));
                $doc['scenes'][$sceneId] = ['kind' => 'geo'] + $chart;
            }
            $this->catalogue = RegionCatalogue::fromArray($doc);
        }

        return $this->catalogue;
    }

    /** @return array<string,array<mixed>> */
    private function charts(): array
    {
        return $this->charts ??= ['sea:mediterranean' => $this->read('mediterranean/manifest.json')];
    }

    /** @return array<mixed> */
    private function read(string $path): array
    {
        $json = file_get_contents($this->sharedDataDir.'/world/'.$path);
        if (false === $json || !\is_array($data = json_decode($json, true, 32, \JSON_THROW_ON_ERROR))) {
            throw new \RuntimeException('Cannot read weather data '.$path);
        }

        return $data;
    }
}
