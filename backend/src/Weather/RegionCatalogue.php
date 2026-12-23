<?php

declare(strict_types=1);

namespace App\Weather;

/**
 * The parsed content of shared/data/world/weather-regions.json: rules, regions and the scene
 * lookup (docs/weather-service.md#region-lookup). check() validates everything, so a bad data file
 * fails on the first read instead of producing wrong weather. Its answer is plain data that
 * WeatherRegions keeps, because every movement sync needs the catalogue.
 *
 * @phpstan-type Station array{kind: string, lat: float, lon: float, tz: string, name: string|null}
 * @phpstan-type Scene array{kind: 'fixed', regionId: string}|array{kind: 'geo', originLat: float, originLon: float, maxX: float, maxZ: float}
 * @phpstan-type Checked array{rules: array{float, float, float, float, float, float, float}, regions: array<string, Station>, scenes: array<string, Scene>}
 */
final class RegionCatalogue
{
    private const EARTH_METRES_PER_DEGREE = 111_320.0;

    /**
     * @param array<string, Station> $regions keyed by id
     * @param array<string, Scene>   $scenes  keyed by scene id
     */
    private function __construct(
        public readonly WeatherRules $rules,
        private readonly array $regions,
        private readonly array $scenes,
    ) {
    }

    public static function fromArray(mixed $doc): self
    {
        return self::fromChecked(self::check($doc));
    }

    /** @param Checked $data an answer of check() */
    public static function fromChecked(array $data): self
    {
        return new self(new WeatherRules(...$data['rules']), $data['regions'], $data['scenes']);
    }

    /** @return Checked */
    public static function check(mixed $doc): array
    {
        $doc = self::arr($doc, 'document');
        $rules = self::arr($doc['rules'] ?? null, 'rules');
        $thresholds = self::arr($rules['seaStateMinWindMs'] ?? null, 'rules.seaStateMinWindMs');
        $fallback = self::arr($rules['fallback'] ?? null, 'rules.fallback');
        $weatherRules = [
            self::num($rules['gameplayWindCapMs'] ?? null, 'gameplayWindCapMs'),
            self::num($thresholds['breeze'] ?? null, 'breeze'),
            self::num($thresholds['rough'] ?? null, 'rough'),
            self::num($thresholds['storm'] ?? null, 'storm'),
            self::num($fallback['windFromDeg'] ?? null, 'fallback.windFromDeg'),
            SpeedUnit::Knots->toMs(self::num($fallback['windSpeedKn'] ?? null, 'fallback.windSpeedKn')),
            $cellSize = self::num($rules['cellSizeDeg'] ?? null, 'cellSizeDeg'),
        ];
        $zones = array_flip(\DateTimeZone::listIdentifiers());

        $regions = [];
        foreach (self::arr($doc['regions'] ?? null, 'regions') as $raw) {
            $raw = self::arr($raw, 'region');
            $id = self::str($raw['id'] ?? null, 'region id');
            $kind = self::str($raw['kind'] ?? null, $id.'.kind');
            $lat = self::num($raw['lat'] ?? null, $id.'.lat');
            $lon = self::num($raw['lon'] ?? null, $id.'.lon');
            $tz = self::str($raw['timeZone'] ?? null, $id.'.timeZone');
            if (1 !== preg_match('/^[a-z0-9-]{1,64}$/', $id) || isset($regions[$id])) {
                throw new \InvalidArgumentException(\sprintf('Region id "%s" is malformed or repeated.', $id));
            }
            if (!\in_array($kind, ['cell', 'port', 'point'], true) || abs($lat) > 90 || abs($lon) > 180) {
                throw new \InvalidArgumentException(\sprintf('Region "%s" has a bad kind or position.', $id));
            }
            if (!isset($zones[$tz])) {
                throw new \InvalidArgumentException(\sprintf('Region "%s" has an unknown time zone "%s".', $id, $tz));
            }
            if ('cell' === $kind && self::cellId($lat, $lon, $cellSize) !== $id) {
                throw new \InvalidArgumentException(\sprintf('Cell "%s" has its point outside the cell.', $id));
            }
            $regions[$id] = ['kind' => $kind, 'lat' => $lat, 'lon' => $lon, 'tz' => $tz, 'name' => isset($raw['name']) ? self::str($raw['name'], 'name') : null];
        }
        if ([] === $regions) {
            throw new \InvalidArgumentException('The weather catalogue has no regions.');
        }

        $scenes = [];
        foreach (self::arr($doc['scenes'] ?? null, 'scenes') as $sceneId => $raw) {
            $raw = self::arr($raw, 'scene');
            $kind = $raw['kind'] ?? null;
            if ('fixed' === $kind) {
                $regionId = self::str($raw['regionId'] ?? null, $sceneId.'.regionId');
                if (!isset($regions[$regionId])) {
                    throw new \InvalidArgumentException(\sprintf('Scene "%s" names an unknown region.', $sceneId));
                }
                $scenes[(string) $sceneId] = ['kind' => 'fixed', 'regionId' => $regionId];
            } elseif ('geo' === $kind) {
                $bounds = self::arr($raw['bounds'] ?? [], 'bounds');
                $scenes[(string) $sceneId] = [
                    'maxX' => self::num($bounds['maxX'] ?? PHP_FLOAT_MAX, 'maxX'),
                    'maxZ' => self::num($bounds['maxZ'] ?? PHP_FLOAT_MAX, 'maxZ'),
                    'kind' => 'geo',
                    'originLat' => self::num($raw['originLat'] ?? null, $sceneId.'.originLat'),
                    'originLon' => self::num($raw['originLon'] ?? null, $sceneId.'.originLon'),
                ];
            } else {
                throw new \InvalidArgumentException(\sprintf('Scene "%s" has an unknown kind.', $sceneId));
            }
        }

        return ['rules' => $weatherRules, 'regions' => $regions, 'scenes' => $scenes];
    }

    /** @return list<WeatherRegion> */
    public function regions(): array
    {
        return array_map(fn (string $id): WeatherRegion => $this->region($id), array_keys($this->regions));
    }

    public function region(string $id): WeatherRegion
    {
        $r = $this->regions[$id] ?? throw new \InvalidArgumentException(\sprintf('Unknown weather region "%s".', $id));

        return new WeatherRegion($id, $r['kind'], $r['lat'], $r['lon'], $r['tz'], $r['name']);
    }

    /**
     * The region for a position in a scene. A "fixed" scene has one region. A "geo" scene maps
     * world metres (+x east, +z north, origin at originLat/originLon) to latitude and longitude,
     * then to a sea cell.
     */
    public function regionForScene(string $sceneId, float $x, float $z): string
    {
        $point = $this->position($sceneId, $x, $z);

        return \is_string($point) ? $point : $this->cellAt($point[0], $point[1]);
    }

    /** @return string|array{float,float} Fixed region id or geographic latitude and longitude. */
    public function position(string $sceneId, float $x, float $z): string|array
    {
        $scene = $this->scenes[$sceneId] ?? throw new \InvalidArgumentException('Unknown scene.');
        if ('fixed' === $scene['kind']) {
            return $scene['regionId'];
        }
        if (!is_finite($x) || !is_finite($z) || abs($x) > $scene['maxX'] || abs($z) > $scene['maxZ']) {
            throw new \OutOfRangeException('Position outside chart.');
        }

        return [$scene['originLat'] + $z / self::EARTH_METRES_PER_DEGREE,
            $scene['originLon'] + $x / (self::EARTH_METRES_PER_DEGREE * cos(deg2rad($scene['originLat'])))];
    }

    /**
     * Modified Shepard weights. A station fades to zero before it can leave
     * the neighbourhood. At a station its own forecast has weight one.
     *
     * @return array<string,float> nearest first
     */
    public function weights(float $lat, float $lon): array
    {
        $distance = [];
        $scale = cos(deg2rad($lat));
        foreach ($this->regions as $id => $region) {
            $distance[$id] = hypot($lat - $region['lat'], ($lon - $region['lon']) * $scale);
        }
        asort($distance, \SORT_NUMERIC);
        $nearest = array_slice($distance, 0, 7, true);
        $first = array_key_first($nearest) ?? throw new \LogicException('Empty catalogue.');
        if ($nearest[$first] < 1e-8) {
            return [$first => 1.0];
        }
        $radius = 7 === \count($nearest) ? array_pop($nearest) : \INF;
        $weights = array_map(static fn (float $d): float => (1 / $d - 1 / $radius) ** 2, $nearest);
        $sum = array_sum($weights);

        return $sum > 0 ? array_map(static fn (float $w): float => $w / $sum, $weights) : [$first => 1.0];
    }

    /** The sea cell containing a point, or the cell whose point is nearest when that cell is land. */
    public function cellAt(float $lat, float $lon): string
    {
        $id = self::cellId($lat, $lon, $this->rules->cellSizeDeg);
        if (isset($this->regions[$id]) && 'cell' === $this->regions[$id]['kind']) {
            return $id;
        }
        $best = null;
        $bestDistance = \INF;
        $cosLat = cos(deg2rad($lat));
        foreach ($this->regions as $key => $region) {
            if ('cell' !== $region['kind']) {
                continue;
            }
            $distance = ($region['lat'] - $lat) ** 2 + (($region['lon'] - $lon) * $cosLat) ** 2;
            if ($distance < $bestDistance) {
                [$best, $bestDistance] = [$key, $distance];
            }
        }

        return $best ?? throw new \InvalidArgumentException('The weather catalogue has no sea cells.');
    }

    /** "med-38n-18e": the south-west corner of the cell, in whole degrees. */
    public static function cellId(float $lat, float $lon, float $size): string
    {
        $south = (int) (floor($lat / $size) * $size);
        $west = (int) (floor($lon / $size) * $size);

        return \sprintf('med-%d%s-%d%s', abs($south), $south < 0 ? 's' : 'n', abs($west), $west < 0 ? 'w' : 'e');
    }

    /** @return array<mixed> */
    private static function arr(mixed $v, string $what): array
    {
        return \is_array($v) ? $v : throw new \InvalidArgumentException(\sprintf('Weather catalogue: %s is not an object or list.', $what));
    }

    private static function num(mixed $v, string $what): float
    {
        return (\is_int($v) || \is_float($v)) && is_finite((float) $v) ? (float) $v : throw new \InvalidArgumentException(\sprintf('Weather catalogue: %s is not a number.', $what));
    }

    private static function str(mixed $v, string $what): string
    {
        return \is_string($v) && '' !== $v ? $v : throw new \InvalidArgumentException(\sprintf('Weather catalogue: %s is not a string.', $what));
    }
}
