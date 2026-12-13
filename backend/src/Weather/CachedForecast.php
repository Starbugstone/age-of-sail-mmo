<?php

declare(strict_types=1);

namespace App\Weather;

/**
 * One cached provider answer for a rounded coordinate (docs/weather-service.md#forecast-cache).
 * Times are UTC milliseconds.
 */
final class CachedForecast
{
    public function __construct(
        /** The coordinate as sent to the provider, e.g. "38.6,19.3" */
        public readonly string $key,
        /** The decoded response body */
        public readonly string $body,
        /** The provider's Expires header, or null when it sent none */
        public readonly ?int $expiresAtMs,
        /** The provider's Last-Modified header exactly as received, for If-Modified-Since */
        public readonly ?string $lastModified,
        /** Last answer from the provider for this key: a 200 or a 304 */
        public readonly int $fetchedAtMs,
    ) {
    }
}
