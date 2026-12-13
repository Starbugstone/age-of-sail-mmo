<?php

declare(strict_types=1);

namespace App\Weather;

/**
 * The credit a player-facing view must show next to weather from a provider whose licence asks
 * for attribution (docs/weather-service.md#attribution). Null for the fallback preset and the
 * test fixture, which carry no third-party data.
 */
final class WeatherAttribution
{
    /** @return array{text: string, provider: string, licence: string, licenceUrl: string, changes: string}|null */
    public static function forSource(string $source): ?array
    {
        return match ($source) {
            MetNorwayProvider::NAME => [
                'text' => 'Data from MET Norway',
                'provider' => 'The Norwegian Meteorological Institute (MET Norway)',
                'licence' => 'CC BY 4.0',
                'licenceUrl' => 'https://creativecommons.org/licenses/by/4.0/',
                'changes' => 'Gameplay wind, Beaufort force and sea state are derived from the forecast.',
            ],
            'open-meteo' => [
                'text' => 'Weather data by Open-Meteo.com',
                'provider' => 'Open-Meteo.com',
                'licence' => 'CC BY 4.0',
                'licenceUrl' => 'https://creativecommons.org/licenses/by/4.0/',
                'changes' => 'Gameplay wind, Beaufort force and sea state are derived from the forecast.',
            ],
            default => null,
        };
    }
}
