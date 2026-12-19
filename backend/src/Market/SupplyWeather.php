<?php

declare(strict_types=1);

namespace App\Market;

use App\Weather\WeatherRegions;
use App\World\WorldMap;
use Doctrine\DBAL\ArrayParameterType;
use Doctrine\DBAL\Connection;

/** A ship can reach harbour before the cargo can be landed. Sample the sea cell at
 * the scheduled arrival, so a change of wind cannot cancel or repeat a delivery.
 */
final class SupplyWeather
{
    public const HEADWIND_MS = 3600000;
    public const STORM_MS = 10800000;
    private const MAX_AGE_MS = 7200000;

    public function __construct(private readonly Connection $db, private readonly WeatherRegions $weather, private readonly WorldMap $world)
    {
    }

    /** @param list<string> $ports
     *
     * @return array<string,\Closure(int):int> scheduled UTC ms to unloading delay in ms
     */
    public function delays(array $ports, int $now): array
    {
        if (!$ports) {
            return [];
        }
        $catalogue = $this->weather->catalogue();
        $towns = $this->world->settlements();
        $cells = $bearings = [];
        foreach ($ports as $port) {
            $town = $towns[$port] ?? null;
            if (!$town) {
                continue;
            }
            $at = $town['harbour'];
            $cells[$port] = $catalogue->regionForScene('sea:mediterranean', $at['x'], $at['z']);
            $bearings[$port] = atan2($town['quay']['x'] - $at['x'], $town['quay']['z'] - $at['z']);
        }
        if (!$cells) {
            return [];
        }
        // One indexed range read for the entire batch, bounded by weather retention.
        $history = [];
        foreach ($this->db->iterateAssociative(
            'SELECT region_id, effective_at_ms, sea_state, wind_from_deg, stale FROM weather_snapshot
             WHERE region_id IN (?) AND effective_at_ms BETWEEN ? AND ? ORDER BY region_id, effective_at_ms',
            [array_values(array_unique($cells)), $now - 7 * 86400000, $now], [ArrayParameterType::STRING]
        ) as $row) {
            $history[$row['region_id']][] = [(int) $row['effective_at_ms'], $row['stale'] ? '' : $row['sea_state'], $row['wind_from_deg']];
        }
        $result = [];
        foreach ($cells as $port => $cell) {
            if (!isset($history[$cell])) {
                continue;
            }
            $samples = $history[$cell];
            $bearing = $bearings[$port];
            $result[$port] = static function (int $at) use ($samples, $bearing): int {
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
                    return 0;
                }
                [$time, $state, $from] = $samples[$lo - 1];
                if ($at - $time > self::MAX_AGE_MS) {
                    return 0;
                }
                if ('storm' === $state) {
                    return self::STORM_MS;
                }

                return in_array($state, ['rough', 'breeze'], true) && null !== $from && cos(deg2rad((float) $from) - $bearing) >= cos(M_PI / 4) ? self::HEADWIND_MS : 0;
            };
        }

        return $result;
    }
}
