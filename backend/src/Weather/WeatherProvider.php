<?php

declare(strict_types=1);

namespace App\Weather;

/**
 * Fetches current conditions for a batch of points. Called only by the scheduled refresh, never
 * during a player request. A point missing from the answer keeps its last good snapshot.
 */
interface WeatherProvider
{
    /** Short name stored with each snapshot, e.g. "open-meteo". */
    public function name(): string;

    /**
     * @param list<WeatherRegion> $regions    at most the refresh batch size
     * @param int|null            $deadlineMs UTC milliseconds after which no new request starts;
     *                                        regions not fetched by then are left out
     *
     * @return array<string, ProviderObservation> keyed by region id
     *
     * @throws WeatherFetchIncomplete   when some regions failed; it carries the others' observations
     * @throws WeatherProviderException when the whole batch failed (timeout, HTTP error, malformed body)
     */
    public function fetch(array $regions, ?int $deadlineMs = null): array;
}
