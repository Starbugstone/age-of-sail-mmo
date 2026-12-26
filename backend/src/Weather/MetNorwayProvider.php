<?php

declare(strict_types=1);

namespace App\Weather;

use Psr\Log\LoggerInterface;
use Symfony\Component\Clock\ClockInterface;
use Symfony\Component\DependencyInjection\Attribute\Autowire;
use Symfony\Contracts\HttpClient\Exception\ExceptionInterface as HttpException;
use Symfony\Contracts\HttpClient\HttpClientInterface;
use Symfony\Contracts\HttpClient\ResponseInterface;

/**
 * MET Norway Locationforecast 2.0 "compact" (https://api.met.no/weatherapi/locationforecast/2.0/documentation).
 * One request per point returns a whole forecast, so answers are kept in a ForecastCache and a
 * point is asked again only once its Expires header has passed and at least the minimum refetch
 * interval has elapsed, with If-Modified-Since set to the stored Last-Modified. Each refresh then
 * reads the forecast step for "now" from the cache. Terms as verified on 2026-12-13 and the
 * attribution: docs/weather-service.md#provider.
 */
final class MetNorwayProvider implements WeatherProvider
{
    public const NAME = 'met-norway';
    public const NO_AGENT = 'MET Norway needs an identifying User-Agent: set WEATHER_MET_NO_USER_AGENT to \'Maestrale/<version> <contact URL or email>\'.';
    /** IMF-fixdate (RFC 9110), always GMT; DATE_RFC7231 is deprecated in PHP 8.5. */
    private const HTTP_DATE = 'D, d M Y H:i:s \G\M\T';
    /** MET Norway answers 403 to coordinates with more than four decimals. */
    private const DECIMALS = 4;
    /** MET Norway echoes the requested point; a larger offset means the answer is for another place. */
    private const MAX_GEOMETRY_OFFSET_DEG = 0.01;
    private const TIME_FORMAT = '!Y-m-d\TH:i:s\Z';

    public function __construct(
        private readonly HttpClientInterface $http,
        private readonly ForecastCache $cache,
        private readonly ClockInterface $clock,
        private readonly LoggerInterface $logger,
        #[Autowire('%env(WEATHER_MET_NO_URL)%')]
        private readonly string $url,
        #[Autowire('%env(WEATHER_MET_NO_USER_AGENT)%')]
        private readonly string $userAgent,
        #[Autowire('%app.weather.http_timeout_sec%')]
        private readonly float $timeoutSec,
        #[Autowire('%app.weather.http_max_duration_sec%')]
        private readonly float $maxDurationSec,
        #[Autowire('%app.weather.max_observation_lead_ms%')]
        private readonly int $leadMs,
        #[Autowire('%app.weather.met_norway.concurrency%')]
        private readonly int $concurrency,
        #[Autowire('%app.weather.met_norway.wave_interval_ms%')]
        private readonly int $waveIntervalMs,
        #[Autowire('%app.weather.met_norway.min_refetch_ms%')]
        private readonly int $minRefetchMs,
        #[Autowire('%app.weather.met_norway.refetch_spread_ms%')]
        private readonly int $refetchSpreadMs,
        #[Autowire('%app.weather.met_norway.jitter_ms%')]
        private readonly int $jitterMs = 0,
    ) {
    }

    public function name(): string
    {
        return self::NAME;
    }

    /**
     * The coordinate as sent to MET Norway and used as the cache key: truncated toward zero to
     * four decimals, trailing zeros removed. 38.6 gives "38.6", -5.35678 gives "-5.3567".
     */
    public static function coordinate(float $degrees): string
    {
        $scale = 10 ** self::DECIMALS;
        // Round away binary noise first (38.6 * 1e4 is 385999.99999999994), then truncate.
        $units = (int) round($degrees * $scale, 6);
        $text = rtrim(rtrim(\sprintf('%.'.self::DECIMALS.'F', $units / $scale), '0'), '.');

        return '-0' === $text ? '0' : $text;
    }

    public static function keyFor(WeatherRegion $region): string
    {
        return self::coordinate($region->lat).','.self::coordinate($region->lon);
    }

    /**
     * A stable shuffle avoids fetching one coastline at a time. Every six cron
     * ticks visit each point once. Vary order within a slot to avoid starvation
     * when a slow provider exhausts the request budget.
     *
     * @param list<WeatherRegion> $regions
     *
     * @return list<WeatherRegion>
     */
    public static function scheduled(array $regions, int $nowMs): array
    {
        $keys = array_map(static fn (WeatherRegion $r): string => hash('sha256', $r->id), $regions);
        array_multisort($keys, SORT_STRING, $regions);
        $slot = intdiv($nowMs, 300_000) % 6;
        $group = array_values(array_filter($regions, static fn (int $i): bool => $i % 6 === $slot, \ARRAY_FILTER_USE_KEY));
        shuffle($group);

        return $group;
    }

    /**
     * @param list<WeatherRegion> $regions
     *
     * @return array<string, ProviderObservation>
     */
    public function cached(array $regions, int $nowMs): array
    {
        $entries = $this->cache->load(self::NAME, array_map(static fn (WeatherRegion $region): string => self::keyFor($region), $regions));
        $out = [];
        foreach ($regions as $region) {
            $entry = $entries[self::keyFor($region)] ?? null;
            // Allow one scheduling round after expiry. If renewal failed,
            // let the normal stale-observation rules take over.
            if (null === $entry || $nowMs >= $this->nextRequestAtMs($entry) + 1_800_000) {
                continue;
            }
            $doc = self::decode($entry->body);
            $observation = null === $doc ? null : self::observation($doc, $nowMs + $this->leadMs);
            if (null !== $observation) {
                $out[$region->id] = $observation;
            }
        }

        return $out;
    }

    public function fetch(array $regions, ?int $deadlineMs = null): array
    {
        if ([] === $regions) {
            return [];
        }
        $agent = trim($this->userAgent);
        if ('' === $agent) {
            // Never send a request MET Norway would refuse as anonymous.
            throw new WeatherFetchIncomplete([], [self::NO_AGENT], true);
        }

        $keys = array_values(array_unique(array_map(static fn (WeatherRegion $region): string => self::keyFor($region), $regions)));
        $cached = $this->cache->load(self::NAME, $keys);
        $nowMs = $this->nowMs();
        /** @var array<string, string> $bodies usable forecast per key */
        $bodies = [];
        $pending = [];
        foreach ($keys as $key) {
            $entry = $cached[$key] ?? null;
            if (null !== $entry && $nowMs < $this->nextRequestAtMs($entry)) {
                $bodies[$key] = $entry->body;
            } else {
                $pending[] = $key;
            }
        }

        $problems = [];
        $stop = false;
        $lastWaveMs = null;
        while ([] !== $pending && !$stop) {
            if (null !== $lastWaveMs) {
                $waitMs = $lastWaveMs + $this->waveIntervalMs - $this->nowMs();
                if ($waitMs > 0) {
                    $this->clock->sleep($waitMs / 1000);
                }
            }
            $lastWaveMs = $this->nowMs();
            if (null !== $deadlineMs && $lastWaveMs >= $deadlineMs) {
                $problems[] = \sprintf('refresh budget spent before %d MET Norway location(s) were fetched', \count($pending));
                $stop = true;
                break;
            }
            $wave = array_splice($pending, 0, max(1, $this->concurrency));
            // Responses are lazy: every request of the wave is in flight before the first is read.
            $responses = [];
            foreach ($wave as $key) {
                if ($this->jitterMs > 0) {
                    $this->clock->sleep(random_int(25, 25 + $this->jitterMs) / 1000);
                    if (null !== $deadlineMs && $this->nowMs() >= $deadlineMs) {
                        $problems[] = 'MET Norway refresh budget spent during request spacing';
                        $stop = true;
                        break;
                    }
                }
                $responses[$key] = $this->request($key, $cached[$key] ?? null, $agent);
            }
            foreach ($responses as $key => $response) {
                $outcome = $this->settle((string) $key, $response, $cached[$key] ?? null);
                if (\is_string($outcome)) {
                    $bodies[$key] = $outcome;
                    continue;
                }
                [$problem, $halt] = $outcome;
                if (!$halt || !$stop) {
                    $problems[] = $problem;
                }
                $stop = $stop || $halt;
            }
        }
        if ($stop && [] !== $pending) {
            $problems[] = \sprintf('%d MET Norway location(s) not requested in this refresh', \count($pending));
        }

        $limitMs = $this->nowMs() + $this->leadMs;
        $docs = [];
        $out = [];
        foreach ($regions as $region) {
            $key = self::keyFor($region);
            if (!isset($bodies[$key])) {
                continue;
            }
            $docs[$key] ??= self::decode($bodies[$key]);
            $observation = null === $docs[$key] ? null : self::observation($docs[$key], $limitMs);
            if (null === $observation) {
                $problems[] = $region->id.': no usable MET Norway forecast step at or before now';
                continue;
            }
            $out[$region->id] = $observation;
        }

        if ([] !== $problems) {
            throw new WeatherFetchIncomplete($out, $problems, $stop);
        }

        return $out;
    }

    /** When MET Norway may be asked again for this point: after Expires and the minimum interval. */
    public function nextRequestAtMs(CachedForecast $entry): int
    {
        $spread = $this->refetchSpreadMs > 0 ? crc32($entry->key) % $this->refetchSpreadMs : 0;

        return max($entry->expiresAtMs ?? 0, $entry->fetchedAtMs + $this->minRefetchMs + $spread);
    }

    private function request(string $key, ?CachedForecast $cached, string $agent): ResponseInterface
    {
        [$lat, $lon] = explode(',', $key);
        $headers = ['User-Agent' => $agent, 'Accept' => 'application/json'];
        if (null !== $cached && null !== $cached->lastModified) {
            $headers['If-Modified-Since'] = $cached->lastModified;
        }

        // The client negotiates and decodes gzip itself; redirects are followed up to three hops.
        return $this->http->request('GET', $this->url, [
            'query' => ['lat' => $lat, 'lon' => $lon, 'altitude' => '0'],
            'headers' => $headers,
            'timeout' => $this->timeoutSec,
            'max_duration' => $this->maxDurationSec,
            'max_redirects' => 3,
        ]);
    }

    /**
     * Stores a new or revalidated answer and returns the usable body, or returns the problem and
     * whether the whole refresh must stop.
     *
     * @return string|array{string, bool}
     */
    private function settle(string $key, ResponseInterface $response, ?CachedForecast $cached): string|array
    {
        try {
            $status = $response->getStatusCode();
            $headers = $response->getHeaders(false);
            if (304 === $status) {
                if (null === $cached) {
                    return [$key.': MET Norway answered 304 without a cached forecast', false];
                }
                $this->cache->save(self::NAME, new CachedForecast(
                    $key,
                    $cached->body,
                    self::httpDateMs($headers['expires'][0] ?? null) ?? $cached->expiresAtMs,
                    $headers['last-modified'][0] ?? $cached->lastModified,
                    $this->nowMs(),
                ));

                return $cached->body;
            }
            if (429 === $status) {
                return ['MET Norway answered 429 Too Many Requests: this refresh stops and retries on a later refresh', true];
            }
            if (403 === $status) {
                $this->logger->error('MET Norway refused the request (403). Check WEATHER_MET_NO_USER_AGENT and the coordinate precision.', ['provider' => self::NAME]);

                return ['MET Norway answered 403 Forbidden: check WEATHER_MET_NO_USER_AGENT (configuration error); this refresh stops', true];
            }
            if (200 !== $status && 203 !== $status) {
                return [\sprintf('%s: MET Norway answered %d', $key, $status), false];
            }
            $body = $response->getContent();
        } catch (HttpException $e) {
            return [$key.': MET Norway did not answer: '.mb_substr($e->getMessage(), 0, 200), false];
        }
        if (203 === $status) {
            $this->logger->warning('MET Norway answered 203: the product is deprecated or in beta.', ['provider' => self::NAME]);
        }
        $doc = self::decode($body);
        [$lat, $lon] = array_map('floatval', explode(',', $key));
        if (null === $doc || !self::matches($doc, $lat, $lon)) {
            return [$key.': MET Norway answered with a body that is not a forecast for this point', false];
        }
        $this->cache->save(self::NAME, new CachedForecast(
            $key,
            $body,
            self::httpDateMs($headers['expires'][0] ?? null),
            $headers['last-modified'][0] ?? null,
            $this->nowMs(),
        ));

        return $body;
    }

    /** @return array<mixed>|null the document when it has a non-empty timeseries */
    private static function decode(string $body): ?array
    {
        try {
            $doc = json_decode($body, true, 32, \JSON_THROW_ON_ERROR);
        } catch (\JsonException) {
            return null;
        }
        if (!\is_array($doc) || !\is_array($doc['properties'] ?? null)) {
            return null;
        }
        $series = $doc['properties']['timeseries'] ?? null;

        return \is_array($series) && [] !== $series && array_is_list($series) ? $doc : null;
    }

    /** @param array<mixed> $doc */
    private static function matches(array $doc, float $lat, float $lon): bool
    {
        $point = \is_array($doc['geometry'] ?? null) ? ($doc['geometry']['coordinates'] ?? null) : null;
        if (!\is_array($point)) {
            return true;
        }
        $answerLon = self::num($point[0] ?? null);
        $answerLat = self::num($point[1] ?? null);

        return null !== $answerLat && null !== $answerLon
            && abs($answerLat - $lat) <= self::MAX_GEOMETRY_OFFSET_DEG && abs($answerLon - $lon) <= self::MAX_GEOMETRY_OFFSET_DEG;
    }

    /**
     * The latest forecast step at or before $limitMs ("now" plus the allowed lead), or null when
     * there is none or the speed unit is unknown. Range checks happen in WindObservation::normalise().
     *
     * @param array<mixed> $doc
     */
    public static function observation(array $doc, int $limitMs): ?ProviderObservation
    {
        /** @var array<mixed> $properties */
        $properties = $doc['properties'];
        $units = \is_array($properties['meta'] ?? null) && \is_array($properties['meta']['units'] ?? null) ? $properties['meta']['units'] : [];
        $unit = \is_string($units['wind_speed'] ?? null) ? SpeedUnit::fromLabel($units['wind_speed']) : SpeedUnit::MetresPerSecond;
        if (null === $unit) {
            return null;
        }

        $best = null;
        foreach ((array) $properties['timeseries'] as $entry) {
            if (!\is_array($entry) || !\is_string($entry['time'] ?? null)) {
                continue;
            }
            $time = \DateTimeImmutable::createFromFormat(self::TIME_FORMAT, $entry['time'], new \DateTimeZone('UTC'));
            if (false === $time) {
                continue;
            }
            $ms = (int) $time->format('Uv');
            if ($ms <= $limitMs && (null === $best || $ms > $best[0])) {
                $best = [$ms, $entry];
            }
        }
        if (null === $best) {
            return null;
        }
        [$bestMs, $entry] = $best;
        $data = \is_array($entry['data'] ?? null) ? $entry['data'] : [];
        $details = self::details($data, 'instant');
        $cloud = self::num($details['cloud_area_fraction'] ?? null);
        // Global forecasts often lack next_1_hours; the 6-hour amount is then the interval.
        $precipitation = self::num(self::details($data, 'next_1_hours')['precipitation_amount'] ?? null)
            ?? self::num(self::details($data, 'next_6_hours')['precipitation_amount'] ?? null);

        return new ProviderObservation(
            $bestMs,
            self::num($details['wind_from_direction'] ?? null),
            self::num($details['wind_speed'] ?? null),
            self::num($details['wind_speed_of_gust'] ?? null),
            $unit,
            null !== $cloud && $cloud >= 0 && $cloud <= 100 ? $cloud / 100 : null,
            null !== $precipitation && $precipitation >= 0 && is_finite($precipitation) ? $precipitation : null,
        );
    }

    /**
     * @param array<mixed> $data
     *
     * @return array<mixed>
     */
    private static function details(array $data, string $period): array
    {
        $block = $data[$period] ?? null;

        return \is_array($block) && \is_array($block['details'] ?? null) ? $block['details'] : [];
    }

    private static function httpDateMs(?string $value): ?int
    {
        if (null === $value) {
            return null;
        }
        $date = \DateTimeImmutable::createFromFormat('!'.self::HTTP_DATE, trim($value), new \DateTimeZone('UTC'));

        return false === $date ? null : (int) $date->format('Uv');
    }

    private static function num(mixed $v): ?float
    {
        return \is_int($v) || \is_float($v) ? (float) $v : null;
    }

    private function nowMs(): int
    {
        return (int) $this->clock->now()->format('Uv');
    }
}
