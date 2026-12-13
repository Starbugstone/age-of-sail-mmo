<?php

declare(strict_types=1);

namespace App\Tests\Unit\Weather;

use Symfony\Component\HttpClient\Response\MockResponse;

/**
 * A trimmed MET Norway compact answer (fixtures/met-norway-compact.json) whose geometry echoes
 * the requested point, as the real service does. Hourly steps from 10:00 to 15:00 UTC on
 * 2026-12-13, then 6-hour steps.
 */
final class MetNorwayFixture
{
    public const LAST_MODIFIED = 'Sun, 13 Dec 2026 09:12:44 GMT';

    /** @return array<string, mixed> */
    public static function document(): array
    {
        $doc = json_decode((string) file_get_contents(__DIR__.'/fixtures/met-norway-compact.json'), true, 32, \JSON_THROW_ON_ERROR);
        \assert(\is_array($doc));

        /** @var array<string, mixed> $doc */
        return $doc;
    }

    /** The fixture for the lat/lon in a request URL. */
    public static function bodyFor(string $url): string
    {
        parse_str((string) parse_url($url, \PHP_URL_QUERY), $query);
        $doc = self::document();
        $doc['geometry'] = ['type' => 'Point', 'coordinates' => [(float) $query['lon'], (float) $query['lat'], 0]];

        return json_encode($doc, \JSON_THROW_ON_ERROR);
    }

    /** A 200 answer for the request URL with MET Norway's cache headers. */
    public static function response(string $url, string $expires, string $lastModified = self::LAST_MODIFIED): MockResponse
    {
        return new MockResponse(self::bodyFor($url), ['response_headers' => [
            'Content-Type' => 'application/json',
            'Expires' => $expires,
            'Last-Modified' => $lastModified,
        ]]);
    }
}
