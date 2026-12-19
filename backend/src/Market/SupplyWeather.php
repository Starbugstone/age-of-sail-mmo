<?php

declare(strict_types=1);

namespace App\Market;

use App\Weather\WeatherRegions;
use App\World\WorldMap;
use Doctrine\DBAL\ArrayParameterType;
use Doctrine\DBAL\Connection;

/** Local fishing skippers decide whether to put out and reef at departure. */
final class SupplyWeather
{
    public function __construct(private readonly Connection $db, private readonly WeatherRegions $weather, private readonly WorldMap $world, private readonly FishingBoats $boats)
    {
    }

    /** @param list<string> $ports
     *
     * @return array<string,\Closure(int):int> departure UTC ms to round-trip speed percent, zero stays home
     */
    public function departures(array $ports, int $now, int $lookback = 604800000): array
    {
        if (!$ports) {
            return [];
        }
        $catalogue = $this->weather->catalogue();
        $towns = $this->world->settlements();
        $cells = [];
        foreach ($ports as $port) {
            $town = $towns[$port] ?? null;
            if (!$town || !$this->boats->serves($port)) {
                continue;
            }
            $at = $town['harbour'];
            $cells[$port] = $catalogue->regionForScene('sea:mediterranean', $at['x'], $at['z']);
        }
        if (!$cells) {
            return [];
        }
        // One indexed range read for the entire batch, bounded by weather retention.
        $history = [];
        foreach ($this->db->iterateAssociative(
            'SELECT region_id, effective_at_ms, sea_state, wind_speed_ms, stale, source FROM weather_snapshot
             WHERE region_id IN (?) AND effective_at_ms BETWEEN ? AND ? ORDER BY region_id, effective_at_ms',
            [array_values(array_unique($cells)), $now - $lookback, $now], [ArrayParameterType::STRING]
        ) as $row) {
            $history[$row['region_id']][] = [(int) $row['effective_at_ms'], $row['stale'] || 'fallback' === $row['source'] ? '' : $row['sea_state'], (float) $row['wind_speed_ms']];
        }
        $result = [];
        foreach ($cells as $port => $cell) {
            if (!isset($history[$cell])) {
                continue;
            }
            $samples = $history[$cell];
            $result[$port] = static function (int $at) use ($samples): int {
                $lo = 0;
                $hi = count($samples);
                while ($lo < $hi) {
                    $mid = intdiv($lo + $hi, 2);
                    if ($samples[$mid][0] <= $at) {
                        $lo = $mid + 1;
                    } else {
                        $hi = $mid;
                    }
                }
                if (!$lo) {
                    return 100;
                }
                [$time, $state, $speed] = $samples[$lo - 1];
                if (!$state || $at - $time >= \App\Movement\PassageClock::VALID_MS) {
                    return 100;
                }

                return self::pace($state, $speed);
            };
        }

        return $result;
    }

    public static function pace(string $state, float $speed): int
    {
        if (in_array($state, ['rough', 'storm'], true)) {
            return 0;
        }

        return 'calm' === $state || $speed < 1.5 ? 65 : ($speed >= 4 ? 110 : 100);
    }
}
