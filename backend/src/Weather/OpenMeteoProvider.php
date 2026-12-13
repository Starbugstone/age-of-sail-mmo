<?php

declare(strict_types=1);

namespace App\Weather;

use Symfony\Component\DependencyInjection\Attribute\Autowire;
use Symfony\Contracts\HttpClient\Exception\ExceptionInterface as HttpException;
use Symfony\Contracts\HttpClient\HttpClientInterface;

/**
 * Open-Meteo forecast API, "current" conditions for many coordinates in one request
 * (https://open-meteo.com/en/docs). The free endpoint is for non-commercial use; a key switches
 * to the customer endpoint. Terms and attribution: docs/weather-service.md#provider.
 */
final class OpenMeteoProvider implements WeatherProvider
{
    public const CURRENT = 'wind_speed_10m,wind_direction_10m,wind_gusts_10m,cloud_cover,precipitation';
    /** Open-Meteo snaps a coordinate to its model grid; a larger offset means the answer is out of order. */
    private const MAX_GRID_OFFSET_DEG = 0.5;

    public function __construct(
        private readonly HttpClientInterface $http,
        #[Autowire('%env(WEATHER_OPEN_METEO_URL)%')]
        private readonly string $url,
        #[Autowire('%env(WEATHER_OPEN_METEO_API_KEY)%')]
        #[\SensitiveParameter]
        private readonly string $apiKey,
        #[Autowire('%app.weather.http_timeout_sec%')]
        private readonly float $timeoutSec,
        #[Autowire('%app.weather.http_max_duration_sec%')]
        private readonly float $maxDurationSec,
    ) {
    }

    public function name(): string
    {
        return 'open-meteo';
    }

    public function fetch(array $regions, ?int $deadlineMs = null): array
    {
        if ([] === $regions) {
            return [];
        }
        $query = [
            'latitude' => implode(',', array_map(static fn (WeatherRegion $r): string => \sprintf('%.4F', $r->lat), $regions)),
            'longitude' => implode(',', array_map(static fn (WeatherRegion $r): string => \sprintf('%.4F', $r->lon), $regions)),
            'current' => self::CURRENT,
            'wind_speed_unit' => 'ms',
            'timeformat' => 'unixtime',
            'timezone' => 'GMT',
        ];
        if ('' !== $this->apiKey) {
            $query['apikey'] = $this->apiKey;
        }
        try {
            $response = $this->http->request('GET', $this->url, [
                'query' => $query,
                'timeout' => $this->timeoutSec,
                'max_duration' => $this->maxDurationSec,
                'headers' => ['Accept' => 'application/json'],
            ]);
            $status = $response->getStatusCode();
            $body = $response->getContent(false);
        } catch (HttpException $e) {
            throw new WeatherProviderException('Open-Meteo did not answer: '.$e->getMessage(), 0, $e);
        }
        try {
            $doc = json_decode($body, true, 16, \JSON_THROW_ON_ERROR);
        } catch (\JsonException $e) {
            throw new WeatherProviderException(\sprintf('Open-Meteo answered %d with a body that is not JSON.', $status), 0, $e);
        }
        if (200 !== $status || !\is_array($doc)) {
            $reason = \is_array($doc) && \is_string($doc['reason'] ?? null) ? mb_substr($doc['reason'], 0, 200) : 'no reason given';
            throw new WeatherProviderException(\sprintf('Open-Meteo answered %d: %s', $status, $reason));
        }
        // One coordinate gives an object, several give a list in request order.
        $items = array_is_list($doc) ? $doc : [$doc];
        if (\count($items) !== \count($regions)) {
            throw new WeatherProviderException(\sprintf('Open-Meteo returned %d locations for %d requested.', \count($items), \count($regions)));
        }

        $out = [];
        foreach ($regions as $i => $region) {
            $item = $items[$i];
            if (!\is_array($item)) {
                throw new WeatherProviderException('Open-Meteo returned a location that is not an object.');
            }
            $lat = self::num($item['latitude'] ?? null);
            $lon = self::num($item['longitude'] ?? null);
            if (null === $lat || null === $lon || abs($lat - $region->lat) > self::MAX_GRID_OFFSET_DEG || abs($lon - $region->lon) > self::MAX_GRID_OFFSET_DEG) {
                throw new WeatherProviderException(\sprintf('Open-Meteo location %d does not match %s.', $i, $region->id));
            }
            $observation = self::observation($item);
            if (null !== $observation) {
                $out[$region->id] = $observation;
            }
        }

        return $out;
    }

    /**
     * Null when the location carries no usable time or unit; the region then keeps its last
     * good snapshot. Range checks on the values happen in WindObservation::normalise().
     *
     * @param array<mixed> $item
     */
    private static function observation(array $item): ?ProviderObservation
    {
        $current = $item['current'] ?? null;
        $units = $item['current_units'] ?? null;
        if (!\is_array($current) || !\is_array($units) || !\is_int($current['time'] ?? null)) {
            return null;
        }
        $unit = \is_string($units['wind_speed_10m'] ?? null) ? SpeedUnit::fromLabel($units['wind_speed_10m']) : null;
        $gustUnit = \is_string($units['wind_gusts_10m'] ?? null) ? SpeedUnit::fromLabel($units['wind_gusts_10m']) : $unit;
        if (null === $unit || $gustUnit !== $unit) {
            return null;
        }
        $cloud = self::num($current['cloud_cover'] ?? null);
        $precipitation = self::num($current['precipitation'] ?? null);

        return new ProviderObservation(
            $current['time'] * 1000,
            self::num($current['wind_direction_10m'] ?? null),
            self::num($current['wind_speed_10m'] ?? null),
            self::num($current['wind_gusts_10m'] ?? null),
            $unit,
            null !== $cloud && $cloud >= 0 && $cloud <= 100 ? $cloud / 100 : null,
            null !== $precipitation && $precipitation >= 0 && is_finite($precipitation) ? $precipitation : null,
        );
    }

    private static function num(mixed $v): ?float
    {
        return \is_int($v) || \is_float($v) ? (float) $v : null;
    }
}
