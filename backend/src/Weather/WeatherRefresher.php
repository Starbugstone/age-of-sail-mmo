<?php

declare(strict_types=1);

namespace App\Weather;

use Psr\Clock\ClockInterface;
use Psr\Log\LoggerInterface;
use Symfony\Component\DependencyInjection\Attribute\Autowire;
use Symfony\Component\Lock\LockFactory;

/**
 * The half-hour refresh (docs/weather-service.md#refresh). Fetches every region in bounded
 * batches, validates each observation, then publishes one revision holding a row for every
 * region in a single transaction. A region without a valid new observation repeats its last
 * good one marked stale, or the fallback preset when it has none.
 *
 * @phpstan-import-type SnapshotRow from WeatherStore
 * @phpstan-import-type PublishedRow from WeatherStore
 */
final class WeatherRefresher
{
    public function __construct(
        private readonly WeatherRegions $regions,
        private readonly WeatherStore $store,
        private readonly WeatherProviders $providers,
        private readonly LockFactory $locks,
        private readonly ClockInterface $clock,
        private readonly LoggerInterface $logger,
        #[Autowire('%app.weather.batch_size%')]
        private readonly int $batchSize,
        #[Autowire('%app.weather.refresh_budget_ms%')]
        private readonly int $budgetMs,
        #[Autowire('%app.weather.refresh_interval_ms%')]
        private readonly int $intervalMs,
        #[Autowire('%app.weather.max_observation_age_ms%')]
        private readonly int $maxObservationAgeMs,
        #[Autowire('%app.weather.max_observation_lead_ms%')]
        private readonly int $maxObservationLeadMs,
        #[Autowire('%app.weather.last_good_max_age_ms%')]
        private readonly int $lastGoodMaxAgeMs,
    ) {
    }

    /** Refreshes with the provider named by WEATHER_PROVIDER. */
    public function refresh(bool $force = false): RefreshResult
    {
        $provider = $this->providers->selected();

        return null === $provider ? new RefreshResult(RefreshResult::DISABLED) : $this->refreshWith($provider, $force);
    }

    public function refreshWith(WeatherProvider $provider, bool $force = false): RefreshResult
    {
        $lock = $this->locks->createLock('app-weather-refresh', 120);
        if (!$lock->acquire()) {
            return new RefreshResult(RefreshResult::BUSY);
        }
        try {
            $startMs = $this->nowMs();
            $last = $this->store->lastRefresh();
            $catalogue = $this->regions->catalogue();
            $regions = $catalogue->regions();
            $errors = [];
            if ($provider instanceof MetNorwayProvider) {
                try {
                    $provider->fetch(MetNorwayProvider::scheduled($regions, $startMs), $startMs + $this->budgetMs);
                } catch (WeatherProviderException $e) {
                    $errors[] = $e->getMessage();
                    $this->logger->warning('Weather cache refresh incomplete: {message}', ['message' => $e->getMessage()]);
                }
            }

            // Compare UTC slots so cron start jitter cannot skip a publication.
            if (!$force && null !== $last && intdiv($startMs, $this->intervalMs) === intdiv($last['started_at_ms'], $this->intervalMs)) {
                return new RefreshResult(RefreshResult::FRESH, errors: $errors);
            }

            $observations = [];
            $sampleMs = $this->nowMs();
            foreach (array_chunk($regions, max(1, $this->batchSize)) as $batch) {
                if ($provider instanceof MetNorwayProvider) {
                    $observations += $provider->cached($batch, $sampleMs);
                    continue;
                }
                if ($this->nowMs() - $startMs > $this->budgetMs) {
                    $errors[] = 'refresh budget spent before every batch was fetched';
                    break;
                }
                try {
                    $observations += $provider->fetch($batch, $startMs + $this->budgetMs);
                } catch (WeatherFetchIncomplete $e) {
                    $observations += $e->observations;
                    array_push($errors, ...$e->problems);
                    $this->logger->warning('Weather batch incomplete: {message}', ['message' => $e->getMessage(), 'provider' => $provider->name()]);
                    if ($e->stopRefresh) {
                        break;
                    }
                } catch (WeatherProviderException $e) {
                    $errors[] = $e->getMessage();
                    $this->logger->warning('Weather batch failed: {message}', ['message' => $e->getMessage(), 'provider' => $provider->name()]);
                }
            }
            $fetchedAtMs = $this->nowMs();

            $previous = $this->store->latestSnapshots();
            $rows = [];
            $counts = ['fresh' => 0, 'stale' => 0, 'fallback' => 0];
            foreach ($regions as $region) {
                $row = null;
                $observation = $observations[$region->id] ?? null;
                if (null !== $observation) {
                    try {
                        $row = $this->freshRow($catalogue->rules, $region->id, $observation, $provider->name(), $startMs, $fetchedAtMs, $previous[$region->id] ?? null);
                        ++$counts['fresh'];
                    } catch (InvalidObservation $e) {
                        $errors[] = $region->id.': '.$e->reason;
                    }
                }
                if (null === $row) {
                    $row = $this->carryOver($previous[$region->id] ?? null, $startMs);
                    if (null !== $row) {
                        ++$counts['stale'];
                    } else {
                        $row = self::fallbackRow($catalogue->rules, $region->id);
                        ++$counts['fallback'];
                    }
                }
                $rows[] = $row;
            }

            $published = $this->store->publish([
                'provider' => $provider->name(),
                'startedAtMs' => $startMs,
                'nextRefreshDueMs' => $startMs + $this->intervalMs,
                ...$counts,
                'error' => [] === $errors ? null : \sprintf('%d problem(s), first: %s', \count($errors), $errors[0]),
            ], $fetchedAtMs, $rows);
            $this->logger->info('Weather revision {revision} published', ['revision' => $published['revision'], ...$counts]);

            return new RefreshResult(RefreshResult::PUBLISHED, $published['revision'], $counts['fresh'], $counts['stale'], $counts['fallback'], $errors);
        } finally {
            $lock->release();
        }
    }

    /**
     * @param PublishedRow|null $previous
     *
     * @return SnapshotRow
     *
     * @throws InvalidObservation
     */
    private function freshRow(WeatherRules $rules, string $regionId, ProviderObservation $o, string $source, int $startMs, int $fetchedAtMs, ?array $previous): array
    {
        if ($o->observedAtMs < $startMs - $this->maxObservationAgeMs) {
            throw new InvalidObservation('too_old', 'The observation is older than the accepted window.');
        }
        if ($o->observedAtMs > $fetchedAtMs + $this->maxObservationLeadMs) {
            throw new InvalidObservation('in_future', 'The observation time is in the future.');
        }
        if (null !== $previous && null !== $previous['observed_at_ms'] && 'fallback' !== $previous['source'] && $o->observedAtMs < $previous['observed_at_ms']) {
            throw new InvalidObservation('older_than_last', 'The observation is older than the one already published.');
        }
        $wind = WindObservation::normalise($o->windFromDeg, $o->windSpeed, $o->speedUnit, $o->gustSpeed, $rules->gameplayWindCapMs);

        return [
            'region_id' => $regionId,
            'observed_at_ms' => $o->observedAtMs,
            'fetched_at_ms' => $fetchedAtMs,
            'wind_from_deg' => $wind->fromDeg,
            'wind_speed_ms' => $wind->speedMs,
            'gust_ms' => $wind->gustMs,
            'sea_state' => $rules->seaStateFor($wind->speedMs)->value,
            'cloud_cover' => $o->cloudCover,
            'precipitation_mm' => $o->precipitationMm,
            'source' => $source,
            'stale' => false,
        ];
    }

    /**
     * @param PublishedRow|null $previous
     *
     * @return SnapshotRow|null
     */
    private function carryOver(?array $previous, int $startMs): ?array
    {
        if (null === $previous || 'fallback' === $previous['source'] || null === $previous['observed_at_ms']
            || $startMs - $previous['observed_at_ms'] > $this->lastGoodMaxAgeMs) {
            return null;
        }
        unset($previous['revision'], $previous['effective_at_ms'], $previous['next_refresh_due_ms']);

        return ['stale' => true] + $previous;
    }

    /** @return SnapshotRow */
    private static function fallbackRow(WeatherRules $rules, string $regionId): array
    {
        $wind = $rules->fallbackWind();

        return [
            'region_id' => $regionId,
            'observed_at_ms' => null,
            'fetched_at_ms' => null,
            'wind_from_deg' => $wind->fromDeg,
            'wind_speed_ms' => $wind->speedMs,
            'gust_ms' => null,
            'sea_state' => $rules->seaStateFor($wind->speedMs)->value,
            'cloud_cover' => null,
            'precipitation_mm' => null,
            'source' => 'fallback',
            'stale' => true,
        ];
    }

    private function nowMs(): int
    {
        return (int) $this->clock->now()->format('Uv');
    }
}
