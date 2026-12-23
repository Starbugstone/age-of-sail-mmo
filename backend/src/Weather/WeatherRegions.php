<?php

declare(strict_types=1);

namespace App\Weather;

use App\World\SharedData;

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
            $files = ['weather-regions.json'];
            foreach (array_keys($this->charts()) as $sceneId) {
                array_push($files, substr($sceneId, 4).'/manifest.json', substr($sceneId, 4).'/weather.json');
            }
            $this->catalogue = RegionCatalogue::fromChecked(SharedData::compiled(
                'weather-catalogue',
                array_map(fn (string $file): string => $this->sharedDataDir.'/world/'.$file, $files),
                fn (): array => RegionCatalogue::check($this->document()),
            ));
        }

        return $this->catalogue;
    }

    /** @return array<mixed> the fixed scenes, with each chart's stations and scene added */
    private function document(): array
    {
        $doc = $this->read('weather-regions.json');
        if (!\is_array($doc['regions'] ?? null) || !\is_array($doc['scenes'] ?? null)) {
            throw new \RuntimeException('Invalid weather regions.');
        }
        foreach ($this->charts() as $sceneId => $chart) {
            $doc['regions'] = array_merge($doc['regions'], $this->read(substr($sceneId, 4).'/weather.json'));
            $doc['scenes'][$sceneId] = ['kind' => 'geo'] + $chart;
        }

        return $doc;
    }

    /** @return array<string,array<mixed>> */
    private function charts(): array
    {
        return $this->charts ??= ['sea:mediterranean' => $this->read('mediterranean/manifest.json')];
    }

    /** @return array<mixed> */
    private function read(string $path): array
    {
        return SharedData::json($this->sharedDataDir.'/world/'.$path);
    }
}
