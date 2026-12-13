<?php

declare(strict_types=1);

namespace App\Weather;

/**
 * A batch where some regions failed. It carries the observations of the regions that
 * succeeded, so the refresh still publishes them, and one message per problem. When
 * $stopRefresh is set (the provider throttled or refused us, or the budget ran out) the
 * refresh starts no further batch.
 */
final class WeatherFetchIncomplete extends WeatherProviderException
{
    /**
     * @param array<string, ProviderObservation> $observations keyed by region id
     * @param non-empty-list<string>             $problems
     */
    public function __construct(
        public readonly array $observations,
        public readonly array $problems,
        public readonly bool $stopRefresh = false,
    ) {
        parent::__construct(1 === \count($problems) ? $problems[0] : \sprintf('%d problem(s), first: %s', \count($problems), $problems[0]));
    }
}
