<?php

declare(strict_types=1);

namespace App\Weather;

use Psr\Clock\ClockInterface;
use Symfony\Component\DependencyInjection\Attribute\Autowire;

/**
 * Reads observations from a JSON file, for development and tests (WEATHER_PROVIDER=fixture).
 * Format: {"default": Obs|null, "regions": {"<region id>": Obs|null}, "fail": bool}, where Obs is
 * {"observedAgoSec" | "observedAt" (ISO 8601), "windFromDeg", "windSpeed", "unit", "gust",
 * "cloudCover", "precipitationMm"}. A null entry leaves that region out of the answer; "fail"
 * makes every batch fail. Values are passed through unchecked so tests can feed invalid data.
 */
final class FixtureProvider implements WeatherProvider
{
    public function __construct(
        #[Autowire('%env(WEATHER_FIXTURE_PATH)%')]
        private readonly string $path,
        private readonly ClockInterface $clock,
    ) {
    }

    public function name(): string
    {
        return 'fixture';
    }

    public function fetch(array $regions, ?int $deadlineMs = null): array
    {
        $json = @file_get_contents($this->path);
        if (false === $json) {
            throw new WeatherProviderException(\sprintf('Cannot read the weather fixture %s.', $this->path));
        }
        try {
            $doc = json_decode($json, true, 16, \JSON_THROW_ON_ERROR);
        } catch (\JsonException $e) {
            throw new WeatherProviderException('The weather fixture is not valid JSON.', 0, $e);
        }
        if (!\is_array($doc) || true === ($doc['fail'] ?? false)) {
            throw new WeatherProviderException('The weather fixture reports a failure.');
        }
        $byRegion = \is_array($doc['regions'] ?? null) ? $doc['regions'] : [];
        $nowMs = (int) $this->clock->now()->format('Uv');
        $out = [];
        foreach ($regions as $region) {
            $entry = \array_key_exists($region->id, $byRegion) ? $byRegion[$region->id] : ($doc['default'] ?? null);
            if (\is_array($entry)) {
                $out[$region->id] = self::observation($entry, $nowMs);
            }
        }

        return $out;
    }

    /** @param array<mixed> $e */
    private static function observation(array $e, int $nowMs): ProviderObservation
    {
        $at = $e['observedAt'] ?? null;
        $observedAtMs = \is_string($at)
            ? (int) (new \DateTimeImmutable($at))->format('Uv')
            : $nowMs - (int) round(self::num($e['observedAgoSec'] ?? 0) ?? 0.0) * 1000;
        $unit = SpeedUnit::fromLabel(\is_string($e['unit'] ?? null) ? $e['unit'] : 'm/s')
            ?? throw new WeatherProviderException('The weather fixture uses an unknown speed unit.');

        return new ProviderObservation(
            $observedAtMs,
            self::num($e['windFromDeg'] ?? null),
            self::num($e['windSpeed'] ?? null),
            self::num($e['gust'] ?? null),
            $unit,
            self::num($e['cloudCover'] ?? null),
            self::num($e['precipitationMm'] ?? null),
        );
    }

    private static function num(mixed $v): ?float
    {
        return \is_int($v) || \is_float($v) ? (float) $v : null;
    }
}
