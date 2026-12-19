<?php

declare(strict_types=1);

namespace App\Weather;

use Doctrine\DBAL\Connection;

/**
 * DBAL access to weather_refresh and weather_snapshot. Times are UTC milliseconds.
 *
 * @phpstan-type SnapshotRow array{region_id: string, observed_at_ms: int|null, fetched_at_ms: int|null, wind_from_deg: float|null, wind_speed_ms: float, gust_ms: float|null, sea_state: string, cloud_cover: float|null, precipitation_mm: float|null, source: string, stale: bool}
 * @phpstan-type PublishedRow array{revision: int, effective_at_ms: int, next_refresh_due_ms: int, region_id: string, observed_at_ms: int|null, fetched_at_ms: int|null, wind_from_deg: float|null, wind_speed_ms: float, gust_ms: float|null, sea_state: string, cloud_cover: float|null, precipitation_mm: float|null, source: string, stale: bool}
 * @phpstan-type RefreshSummary array{provider: string, startedAtMs: int, nextRefreshDueMs: int, fresh: int, stale: int, fallback: int, error: string|null}
 */
final class WeatherStore
{
    private const INSERT_CHUNK = 100;

    public function __construct(private readonly Connection $db, private readonly ?\App\Movement\FleetWeather $fleet = null)
    {
    }

    /** @return array{revision: int, started_at_ms: int, effective_at_ms: int}|null */
    public function lastRefresh(): ?array
    {
        $row = $this->db->fetchAssociative('SELECT revision, started_at_ms, effective_at_ms FROM weather_refresh ORDER BY revision DESC LIMIT 1');

        return false === $row ? null : [
            'revision' => (int) $row['revision'],
            'started_at_ms' => (int) $row['started_at_ms'],
            'effective_at_ms' => (int) $row['effective_at_ms'],
        ];
    }

    /** @return array<string, PublishedRow> the newest revision's rows, keyed by region id */
    public function latestSnapshots(): array
    {
        $rows = $this->db->fetchAllAssociative(
            'SELECT s.*, r.next_refresh_due_ms FROM weather_snapshot s JOIN weather_refresh r ON r.revision = s.revision
             WHERE s.revision = (SELECT MAX(revision) FROM weather_refresh)',
        );
        $out = [];
        foreach ($rows as $row) {
            $out[(string) $row['region_id']] = self::row($row);
        }

        return $out;
    }

    /**
     * At most six stations and two revisions. Each branch seeks the
     * (region_id, effective_at_ms) index, including on a historical read.
     *
     * @param list<string> $ids
     *
     * @return array<string, list<PublishedRow>>
     */
    public function neighbourhood(array $ids, int $atMs): array
    {
        if ([] === $ids || \count($ids) > 6) {
            throw new \InvalidArgumentException('Expected one to six stations.');
        }
        $query = '(SELECT s.*, r.next_refresh_due_ms FROM weather_snapshot s JOIN weather_refresh r ON r.revision = s.revision
            WHERE s.region_id = ? AND s.effective_at_ms <= ? ORDER BY s.effective_at_ms DESC LIMIT 2)';
        $params = [];
        foreach ($ids as $id) {
            array_push($params, $id, $atMs);
        }
        $out = [];
        $sql = implode(' UNION ALL ', array_fill(0, \count($ids), $query)).' ORDER BY effective_at_ms DESC';
        foreach ($this->db->fetchAllAssociative($sql, $params) as $row) {
            $out[(string) $row['region_id']][] = self::row($row);
        }

        return $out;
    }

    /**
     * Effective times of the revisions published in ($afterMs, $upToMs], ascending. Revisions
     * take effect in revision order, so this walks the primary key.
     *
     * @return list<int>
     */
    public function publicationTimes(int $afterMs, int $upToMs): array
    {
        return array_map(intval(...), $this->db->fetchFirstColumn(
            'SELECT effective_at_ms FROM weather_refresh WHERE effective_at_ms > ? AND effective_at_ms <= ? ORDER BY revision',
            [$afterMs, $upToMs],
        ));
    }

    /** @return PublishedRow|null the region's newest row in effect at $atMs */
    public function snapshotAt(string $regionId, int $atMs): ?array
    {
        $row = $this->db->fetchAssociative(
            'SELECT s.*, r.next_refresh_due_ms FROM weather_snapshot s JOIN weather_refresh r ON r.revision = s.revision
             WHERE s.region_id = ? AND s.effective_at_ms <= ? ORDER BY s.effective_at_ms DESC, s.revision DESC LIMIT 1',
            [$regionId, $atMs],
        );

        return false === $row ? null : self::row($row);
    }

    /**
     * Writes one refresh and every region's row in one transaction, so readers see all regions
     * of a revision or none. The newest refresh row is locked to number the revision; the
     * primary key refuses a second publisher that raced past the cron lock.
     *
     * @param RefreshSummary    $refresh
     * @param list<SnapshotRow> $rows
     *
     * @return array{revision: int, effectiveAtMs: int}
     */
    public function publish(array $refresh, int $effectiveAtMs, array $rows): array
    {
        return $this->db->transactional(function () use ($refresh, $effectiveAtMs, $rows): array {
            $last = $this->db->fetchAssociative('SELECT revision, effective_at_ms FROM weather_refresh ORDER BY revision DESC LIMIT 1 FOR UPDATE');
            $revision = false === $last ? 1 : (int) $last['revision'] + 1;
            // Effective times strictly increase, so a later revision never hides behind an earlier one.
            $effective = false === $last ? $effectiveAtMs : max($effectiveAtMs, (int) $last['effective_at_ms'] + 1);
            $this->db->insert('weather_refresh', [
                'revision' => $revision,
                'started_at_ms' => $refresh['startedAtMs'],
                'effective_at_ms' => $effective,
                'next_refresh_due_ms' => $refresh['nextRefreshDueMs'],
                'provider' => $refresh['provider'],
                'regions_fresh' => $refresh['fresh'],
                'regions_stale' => $refresh['stale'],
                'regions_fallback' => $refresh['fallback'],
                'error' => null === $refresh['error'] ? null : mb_substr($refresh['error'], 0, 255),
            ]);
            foreach (array_chunk($rows, self::INSERT_CHUNK) as $chunk) {
                $values = [];
                $params = [];
                foreach ($chunk as $row) {
                    $values[] = '(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)';
                    array_push(
                        $params,
                        $revision, $row['region_id'], $effective, $row['observed_at_ms'], $row['fetched_at_ms'], $row['wind_from_deg'],
                        $row['wind_speed_ms'], $row['gust_ms'], $row['sea_state'], $row['cloud_cover'], $row['precipitation_mm'],
                        $row['source'], $row['stale'] ? 1 : 0,
                    );
                }
                $this->db->executeStatement(
                    'INSERT INTO weather_snapshot (revision, region_id, effective_at_ms, observed_at_ms, fetched_at_ms, wind_from_deg, wind_speed_ms, gust_ms, sea_state, cloud_cover, precipitation_mm, source, stale)
                     VALUES '.implode(', ', $values),
                    $params,
                );
            }

            $this->fleet?->publish($effective, $rows);

            return ['revision' => $revision, 'effectiveAtMs' => $effective];
        });
    }

    /**
     * Deletes refreshes that started before $cutoffMs, in bounded batches, always keeping the
     * newest one so every region still has a last snapshot. Returns the number of rows deleted.
     */
    public function deleteBefore(int $cutoffMs, int $batch = 5000): int
    {
        $keep = $this->db->fetchOne('SELECT MAX(revision) FROM weather_refresh');
        if (null === $keep || false === $keep) {
            return 0;
        }
        $below = $this->db->fetchOne(
            'SELECT MAX(revision) FROM weather_refresh WHERE started_at_ms < ? AND revision < ?',
            [$cutoffMs, (int) $keep],
        );
        if (null === $below || false === $below) {
            return 0;
        }
        $deleted = 0;
        do {
            $n = $this->db->executeStatement('DELETE FROM weather_snapshot WHERE revision <= ? LIMIT '.$batch, [(int) $below]);
            $deleted += $n;
        } while ($n === $batch);

        return $deleted + $this->db->executeStatement('DELETE FROM weather_refresh WHERE revision <= ?', [(int) $below]);
    }

    /**
     * @param array<string, mixed> $r
     *
     * @return PublishedRow
     */
    private static function row(array $r): array
    {
        $float = static fn (mixed $v): ?float => null === $v ? null : (float) $v;
        $int = static fn (mixed $v): ?int => null === $v ? null : (int) $v;

        return [
            'revision' => (int) $r['revision'],
            'effective_at_ms' => (int) $r['effective_at_ms'],
            'next_refresh_due_ms' => (int) $r['next_refresh_due_ms'],
            'region_id' => (string) $r['region_id'],
            'observed_at_ms' => $int($r['observed_at_ms']),
            'fetched_at_ms' => $int($r['fetched_at_ms']),
            'wind_from_deg' => $float($r['wind_from_deg']),
            'wind_speed_ms' => (float) $r['wind_speed_ms'],
            'gust_ms' => $float($r['gust_ms']),
            'sea_state' => (string) $r['sea_state'],
            'cloud_cover' => $float($r['cloud_cover']),
            'precipitation_mm' => $float($r['precipitation_mm']),
            'source' => (string) $r['source'],
            'stale' => (bool) $r['stale'],
        ];
    }
}
