<?php

declare(strict_types=1);

namespace App\World;

use Symfony\Contracts\Cache\CacheInterface;

/**
 * Read-only view of the shared world definitions in shared/data (the same files the browser
 * lab reads). World metres, +x east, +z north.
 *
 * @phpstan-type Point array{x: float, z: float}
 * @phpstan-type Settlement array{id: string, name: string, rank: int, pos: Point, harbour: Point, quay: Point}
 * @phpstan-type Place array{id: string, kind: string, name: string, pos: Point}
 * @phpstan-type Bounds array{minX: float, maxX: float, minZ: float, maxZ: float}
 * @phpstan-type Region array{id: string, bounds: Bounds, settlements: list<Settlement>, places: list<Place>}
 */
final class WorldMap
{
    public function __construct(
        private readonly string $sharedDataDir,
        private readonly CacheInterface $cache,
    ) {
    }

    /** @return Region */
    public function region(): array
    {
        $manifest = $this->readJson('world/mediterranean/manifest.json');
        $settlements = $this->readJson('world/mediterranean/atlas.json');
        $bounds = self::arr($manifest['bounds'] ?? null);

        return [
            'id' => self::str($manifest['regionId'] ?? null),
            'bounds' => [
                'minX' => self::num($bounds['minX'] ?? null),
                'maxX' => self::num($bounds['maxX'] ?? null),
                'minZ' => self::num($bounds['minZ'] ?? null),
                'maxZ' => self::num($bounds['maxZ'] ?? null),
            ],
            'settlements' => array_map(static fn (mixed $s): array => [
                'id' => self::str(self::arr($s)['id'] ?? null),
                'name' => self::str(self::arr($s)['name'] ?? null),
                'pos' => self::point(self::arr($s)['pos'] ?? null),
                'rank' => (int) self::num(self::arr($s)['rank'] ?? null),
                'quay' => self::quay(self::arr($s)),
                'harbour' => self::point(self::arr($s)['approach'] ?? null),
            ], array_values(self::arr($settlements['towns'] ?? null))),
            'places' => array_map(static fn (mixed $p): array => [
                'id' => self::str(self::arr($p)['id'] ?? null),
                'kind' => self::str(self::arr($p)['kind'] ?? null),
                'name' => self::str(self::arr($p)['name'] ?? null),
                'pos' => self::point(self::arr($p)['pos'] ?? null),
            ], array_values(self::arr($manifest['places'] ?? null))),
        ];
    }

    /**
     * Coastline and shallows rings for drawing, rounded to whole metres. Cached until the chart
     * file changes.
     *
     * @return array{coastlines: list<list<array{int, int}>>, shallows: list<list<array{int, int}>>}
     */
    public function chart(): array
    {
        $file = $this->path('world/mediterranean/coast.json');
        $key = 'world_chart_'.md5($file.'|'.(string) @filemtime($file));

        return $this->cache->get($key, function () {
            $chart = $this->readJson('world/mediterranean/coast.json');
            $rings = static fn (mixed $list): array => array_map(
                static fn (mixed $ring): array => array_map(
                    static fn (mixed $p): array => [(int) round(self::num(self::arr($p)['x'] ?? null)), (int) round(self::num(self::arr($p)['z'] ?? null))],
                    array_values(self::arr($ring)),
                ),
                array_values(self::arr($list)),
            );

            return ['coastlines' => $rings($chart['coastlines'] ?? null), 'shallows' => $rings($chart['shallows'] ?? null)];
        });
    }

    /** @return Settlement|null */
    public function settlement(string $id): ?array
    {
        return $this->settlements()[$id] ?? null;
    }

    /** @return array<string, Settlement> */
    public function settlements(): array
    {
        $file = $this->path('world/mediterranean/atlas.json');
        $key = 'ports_'.md5($file.'|'.(string) filemtime($file));

        return $this->cache->get($key, fn () => array_column($this->region()['settlements'], null, 'id'));
    }

    /**
     * @param array<array-key,mixed> $s
     *
     * @return Point
     */
    private static function quay(array $s): array
    {
        $a = self::point($s['landing'] ?? null);
        $b = self::point($s['approach'] ?? null);

        return ['x' => ($a['x'] + $b['x']) / 2, 'z' => ($a['z'] + $b['z']) / 2];
    }

    /** @return array<string, mixed> */
    private function readJson(string $relative): array
    {
        $raw = file_get_contents($this->path($relative));
        if (false === $raw) {
            throw new \RuntimeException(\sprintf('Cannot read shared data file "%s".', $relative));
        }
        $data = json_decode($raw, true, 64, \JSON_THROW_ON_ERROR);
        if (!\is_array($data)) {
            throw new \RuntimeException(\sprintf('Shared data file "%s" is not a JSON object.', $relative));
        }

        /** @var array<string, mixed> */
        return $data;
    }

    private function path(string $relative): string
    {
        return rtrim($this->sharedDataDir, '/').'/'.$relative;
    }

    /** @return array<array-key, mixed> */
    private static function arr(mixed $value): array
    {
        return \is_array($value) ? $value : [];
    }

    private static function str(mixed $value): string
    {
        return \is_string($value) ? $value : '';
    }

    private static function num(mixed $value): float
    {
        return \is_int($value) || \is_float($value) ? (float) $value : 0.0;
    }

    /** @return Point */
    private static function point(mixed $value): array
    {
        $p = self::arr($value);

        return ['x' => self::num($p['x'] ?? null), 'z' => self::num($p['z'] ?? null)];
    }
}
