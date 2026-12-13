<?php

declare(strict_types=1);

namespace App\Weather;

use Doctrine\DBAL\ArrayParameterType;
use Doctrine\DBAL\Connection;
use Doctrine\DBAL\ParameterType;

/** ForecastCache in the weather_forecast_cache table, one row per provider and coordinate. */
final class DbalForecastCache implements ForecastCache
{
    public function __construct(private readonly Connection $db)
    {
    }

    public function load(string $provider, array $keys): array
    {
        if ([] === $keys) {
            return [];
        }
        $rows = $this->db->fetchAllAssociative(
            'SELECT coord_key, body, expires_at_ms, last_modified, fetched_at_ms FROM weather_forecast_cache WHERE provider = ? AND coord_key IN (?)',
            [$provider, $keys],
            [ParameterType::STRING, ArrayParameterType::STRING],
        );
        $out = [];
        foreach ($rows as $row) {
            $key = (string) $row['coord_key'];
            $out[$key] = new CachedForecast(
                $key,
                (string) $row['body'],
                null === $row['expires_at_ms'] ? null : (int) $row['expires_at_ms'],
                null === $row['last_modified'] ? null : (string) $row['last_modified'],
                (int) $row['fetched_at_ms'],
            );
        }

        return $out;
    }

    public function save(string $provider, CachedForecast $forecast): void
    {
        $this->db->executeStatement(
            'INSERT INTO weather_forecast_cache (provider, coord_key, body, expires_at_ms, last_modified, fetched_at_ms) VALUES (?, ?, ?, ?, ?, ?)
             ON DUPLICATE KEY UPDATE body = VALUES(body), expires_at_ms = VALUES(expires_at_ms), last_modified = VALUES(last_modified), fetched_at_ms = VALUES(fetched_at_ms)',
            [$provider, $forecast->key, $forecast->body, $forecast->expiresAtMs, $forecast->lastModified, $forecast->fetchedAtMs],
        );
    }
}
