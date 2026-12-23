<?php

declare(strict_types=1);

namespace App\Movement;

use App\Company\Officers;
use App\Shipyard\Refits;
use App\Weather\Solar;
use App\World\SharedData;

/**
 * Reads the movement inputs from shared/data: hull catalogue, voyage constants, sea-state
 * factors, movement tuning, the lab forecast, the chart manifest and coastlines. Parsed files
 * are kept for the life of the object.
 *
 * @phpstan-type FishingGround array{
 *     id: string,
 *     name: string,
 *     kind: string,
 *     method: string,
 *     radiusM: int,
 *     minUnits: int,
 *     maxUnits: int,
 *     boutMultiplier: float,
 *     nightOnly: bool,
 *     x: float,
 *     z: float
 * }
 */
final class MovementData
{
    /** @var array<string, array<string, mixed>> */
    private array $files = [];

    private ?CoastGuard $coast = null;
    private ?Officers $officers = null;

    public function __construct(
        private readonly string $sharedDataDir,
    ) {
    }

    public function tuning(): Tuning
    {
        return Tuning::fromArray($this->read('sailing/movement.json'));
    }

    public function voyage(): Voyage
    {
        $voyage = $this->read('sailing/voyage.json');
        $weather = $this->read('ocean/weather.json');

        return new Voyage(
            Json::float($voyage['groundScale'] ?? null),
            Json::float($voyage['hardTurnScale'] ?? null),
            Json::float($voyage['furledCoastFactor'] ?? null),
            array_map(static fn (mixed $v): float => Json::float($v), Json::arr($weather['passageSpeedFactor'] ?? null)),
            Json::float($voyage['sailingWindFloorMs'] ?? null),
            Json::float($voyage['sailingWindFullMs'] ?? null),
        );
    }

    public function windClock(): WindClock
    {
        $data = $this->read('ocean/lab-weather.json');
        $forecast = array_map(static function (mixed $e): array {
            $entry = Json::arr($e);

            return [
                'atSec' => Json::int($entry['atSec'] ?? null),
                'sea' => Json::str($entry['sea'] ?? null),
                'windFromDeg' => Json::float($entry['windFromDeg'] ?? null),
                'windKn' => Json::float($entry['windKn'] ?? null),
            ];
        }, array_values(Json::arr($data['forecast'] ?? null)));
        if ([] === $forecast) {
            throw new \UnexpectedValueException('The lab forecast is empty.');
        }

        return new WindClock(Json::int($data['periodSec'] ?? null), $forecast);
    }

    public function seaSceneId(): string
    {
        return 'sea:'.Json::str($this->manifest()['regionId'] ?? null);
    }

    /** Spawn pose from the chart manifest, at rest. */
    public function spawn(): Pose
    {
        $spawn = Json::arr($this->manifest()['spawn'] ?? null);
        $pos = Json::arr($spawn['pos'] ?? null);

        return new Pose(Json::float($pos['x'] ?? null), Json::float($pos['z'] ?? null), Json::float($spawn['headingRad'] ?? null), 0.0);
    }

    public function hull(string $id, int $refits = 0): ?Hull
    {
        if (1 !== preg_match('/^[a-z0-9-]{1,64}$/', $id) || !is_file($this->path('ships/'.$id.'.json'))) {
            return null;
        }
        $h = $this->read('ships/'.$id.'.json');
        if (($h['id'] ?? null) !== $id) {
            return null;
        }
        $polar = Json::arr($h['polar'] ?? null);
        $physics = Json::arr($h['physics'] ?? null);
        $yard = $refits ? $this->read('economy/lab-shipyard.json') : [];
        $rowing = ($refits & Refits::SWEEPS) ? Json::float($yard['rowingMultiplier'] ?? null) : 1.0;
        $acceleration = ($refits & Refits::CANVAS) ? Json::float($yard['accelerationTimeMultiplier'] ?? null) : 1.0;
        $boatswain = $this->officers()->atSea($refits, 'boatswain');
        $gather = (int) ($boatswain['gather'] ?? 0);
        $turn = (int) ($boatswain['turn'] ?? 0);
        $angles = Json::floats($polar['twaDeg'] ?? null);
        $factors = Json::floats($polar['speedFactor'] ?? null);
        $edge = (int) ($this->officers()->atSea($refits, 'pilot')['closeHauled'] ?? 0);
        if ($edge > 0) {
            $factors = array_map(static fn (float $factor, float $deg): float => $deg <= Officers::CLOSE_DEG ? $factor * (100 + $edge) / 100 : $factor, $factors, $angles);
        }

        return new Hull(
            $id,
            Json::float($h['massEmptyKg'] ?? null),
            Json::float($h['cargoCapacityKg'] ?? null),
            Json::float($h['rowingSpeedMs'] ?? null) * $rowing,
            Json::float($h['maxSpeedMs'] ?? null),
            Json::float($h['accelTimeSec'] ?? null) * $acceleration * (100 - $gather) / 100,
            Json::float($h['coastTimeSec'] ?? null),
            Json::float($h['maxYawRateRadS'] ?? null) * (100 + $turn) / 100,
            $angles,
            $factors,
            // Leave room to turn a loaded hull in the illustrative 1:4 shallows.
            ceil(hypot(Json::float($h['lengthM'] ?? null), Json::float($h['beamM'] ?? null)) / 2 + 4 * Json::float($h['draftLoadedM'] ?? null)),
            Json::float($physics['capsuleLengthM'] ?? null),
            Json::float($physics['capsuleRadiusM'] ?? null),
        );
    }

    public function officers(): Officers
    {
        return $this->officers ??= new Officers($this->sharedDataDir);
    }

    public function canAnchor(Pose $pose, string $hull, int $ms): bool
    {
        $bow = Json::float($this->read('ships/'.$hull.'.json')['lengthM'] ?? null) / 2;
        $x = $pose->x + sin($pose->h) * $bow;
        $z = $pose->z + cos($pose->h) * $bow;
        $max = Json::float($this->read('sailing/anchor.json')['maxDepthM'] ?? null);
        if (null !== $this->coastGuard()->check($x, $z)) {
            return false;
        }
        if ($this->coastGuard()->clearance($x, $z, 4 * $max + 1) <= 4 * $max) {
            return true;
        }

        return $this->onShallowBank($x, $z, $ms);
    }

    public function onShallowBank(float $x, float $z, int $ms): bool
    {
        $catalog = $this->read('world/mediterranean/fishing-grounds.json');
        foreach (Json::arr($catalog['grounds'] ?? []) as $raw) {
            $g = Json::arr($raw);
            if ('bank' !== ($g['kind'] ?? null)) {
                continue;
            }
            $radius = Json::int($g['radiusM'] ?? null);
            $spots = Json::arr($g['spots'] ?? []);
            if (!$spots) {
                continue;
            }
            $p = Json::arr($spots[intdiv($ms, 86400000) % count($spots)]);
            if (hypot($x - Json::float($p['x'] ?? null), $z - Json::float($p['z'] ?? null)) <= $radius) {
                return true;
            }
        }
        $radius = Json::int($catalog['coastalRadiusM'] ?? null);
        foreach ($this->read('world/mediterranean/banks.json') as $spots) {
            $p = $this->reefSpot(Json::arr($spots), $ms);
            if (null !== $p && hypot($x - $p['x'], $z - $p['z']) <= $radius) {
                return true;
            }
        }

        return false;
    }

    /**
     * The old harbour marks have no charted depth. Never grant a new
     * anchorage or cast from that file during a partial deployment.
     *
     * @param array<array-key, mixed> $spots
     *
     * @return array{x: float, z: float}|null
     */
    private function reefSpot(array $spots, int $ms): ?array
    {
        if (!$spots) {
            return null;
        }
        $p = Json::arr($spots[intdiv($ms, 86400000) % count($spots)]);
        $depth = Json::int($p['depthM'] ?? 0);
        if ($depth <= 0 || $depth > Json::float($this->read('sailing/anchor.json')['maxDepthM'] ?? null)) {
            return null;
        }

        return ['x' => Json::float($p['x'] ?? null), 'z' => Json::float($p['z'] ?? null)];
    }

    /** @return FishingGround|null */
    public function offshoreGroundAt(Pose $pose, int $ms): ?array
    {
        $catalog = $this->read('world/mediterranean/fishing-grounds.json');
        foreach (Json::arr($catalog['grounds'] ?? []) as $raw) {
            $g = Json::arr($raw);
            $kind = Json::str($g['kind'] ?? null);
            $radius = Json::int($g['radiusM'] ?? null);
            if ('trolling-lane' === $kind) {
                $from = Json::arr($g['from'] ?? null);
                $to = Json::arr($g['to'] ?? null);
                $fx = Json::float($from['x'] ?? null);
                $fz = Json::float($from['z'] ?? null);
                $tx = Json::float($to['x'] ?? null);
                $tz = Json::float($to['z'] ?? null);
                if (self::segmentDistance($pose->x, $pose->z, $fx, $fz, $tx, $tz) <= $radius) {
                    return [
                        'id' => Json::str($g['id'] ?? null),
                        'name' => Json::str($g['name'] ?? null),
                        'kind' => $kind,
                        'method' => Json::str($g['method'] ?? null),
                        'radiusM' => $radius,
                        'minUnits' => Json::int($g['minUnits'] ?? null),
                        'maxUnits' => Json::int($g['maxUnits'] ?? null),
                        'boutMultiplier' => isset($g['boutMultiplier']) ? Json::float($g['boutMultiplier']) : 1.0,
                        'nightOnly' => (bool) ($g['nightOnly'] ?? false),
                        'x' => ($fx + $tx) / 2,
                        'z' => ($fz + $tz) / 2,
                    ];
                }
                continue;
            }
            $spots = Json::arr($g['spots'] ?? []);
            if (!$spots) {
                continue;
            }
            $p = Json::arr($spots[intdiv($ms, 86400000) % count($spots)]);
            $cx = Json::float($p['x'] ?? null);
            $cz = Json::float($p['z'] ?? null);
            if (hypot($pose->x - $cx, $pose->z - $cz) <= $radius) {
                return [
                    'id' => Json::str($g['id'] ?? null),
                    'name' => Json::str($g['name'] ?? null),
                    'kind' => $kind,
                    'method' => Json::str($g['method'] ?? null),
                    'radiusM' => $radius,
                    'minUnits' => Json::int($g['minUnits'] ?? null),
                    'maxUnits' => Json::int($g['maxUnits'] ?? null),
                    'boutMultiplier' => isset($g['boutMultiplier']) ? Json::float($g['boutMultiplier']) : 1.0,
                    'nightOnly' => (bool) ($g['nightOnly'] ?? false),
                    'x' => $cx,
                    'z' => $cz,
                ];
            }
        }

        return null;
    }

    /** @return FishingGround|null */
    public function fishingGroundAt(Pose $pose, string $port, int $ms): ?array
    {
        $offshore = $this->offshoreGroundAt($pose, $ms);
        if (null !== $offshore) {
            return $offshore;
        }
        $spots = Json::arr($this->read('world/mediterranean/banks.json')[$port] ?? []);
        $p = $this->reefSpot($spots, $ms);
        if (null === $p) {
            return null;
        }
        $catalog = $this->read('world/mediterranean/fishing-grounds.json');
        $radius = Json::int($catalog['coastalRadiusM'] ?? null);
        $cx = $p['x'];
        $cz = $p['z'];
        if (hypot($pose->x - $cx, $pose->z - $cz) > $radius) {
            return null;
        }

        return [
            'id' => 'coastal:'.$port,
            'name' => 'Coastal reef',
            'kind' => 'reef',
            'method' => 'anchor',
            'radiusM' => $radius,
            'minUnits' => 2,
            'maxUnits' => 4,
            'boutMultiplier' => 1.0,
            'nightOnly' => false,
            'x' => $cx,
            'z' => $cz,
        ];
    }

    public function onBank(Pose $pose, string $port, int $ms): bool
    {
        return null !== $this->fishingGroundAt($pose, $port, $ms);
    }

    /** @param array{id:string,x:float,z:float,boutMultiplier:float,...} $ground */
    public function feedingBout(array $ground, int $ms): bool
    {
        if ($ground['boutMultiplier'] <= 1.0) {
            return false;
        }
        if ($this->solarElevationDeg($ground['x'], $ground['z'], $ms) < -6.0) {
            return false;
        }
        $catalog = $this->read('world/mediterranean/fishing-grounds.json');
        $windowSec = Json::int($catalog['boutWindowSec'] ?? 900);
        $threshold = Json::int($catalog['boutThreshold'] ?? 40);
        $window = intdiv($ms, $windowSec * 1000);
        $key = 'aos/med-bout/v1/'.$ground['id'].'/'.$window;

        return (self::fnv1a32($key) % 100) < $threshold;
    }

    /** @param FishingGround $ground */
    public function isLampOpen(array $ground, int $ms): bool
    {
        return !$ground['nightOnly'] || $this->solarElevationDeg($ground['x'], $ground['z'], $ms) <= 6.0;
    }

    /** @param FishingGround $ground */
    public function catchUnits(array $ground, int $elapsedMs, bool $bout): int
    {
        $rules = $this->fishing();
        $minMs = $rules['minCastSec'] * 1000;
        $spanMs = max(1000, ($rules['maxCastSec'] - $rules['minCastSec']) * 1000);
        if ($elapsedMs < $minMs) {
            return 0;
        }
        $dtMs = min($spanMs, $elapsedMs - $minMs);
        $base = $ground['minUnits'] + intdiv(($ground['maxUnits'] - $ground['minUnits']) * $dtMs, $spanMs);

        return $bout && $ground['boutMultiplier'] > 1.0
            ? intdiv($base * (int) round($ground['boutMultiplier'] * 100), 100)
            : $base;
    }

    public function solarElevationDeg(float $x, float $z, int $ms): float
    {
        return Solar::elevationDeg($ms, Json::float($this->manifest()['originLat'] ?? 38.0) + $z / 111320.0, $this->longitude($x));
    }

    /** Apparent solar hour at this easting, as the sky over the ship shows it. */
    public function solarHour(float $x, int $ms): float
    {
        return Solar::hour($ms, $this->longitude($x));
    }

    private function longitude(float $x): float
    {
        $manifest = $this->manifest();

        return Json::float($manifest['originLon'] ?? 15.0) + $x / (111320.0 * cos(deg2rad(Json::float($manifest['originLat'] ?? 38.0))));
    }

    private static function fnv1a32(string $s): int
    {
        $h = 0x811C9DC5;
        for ($i = 0, $n = strlen($s); $i < $n; ++$i) {
            $h = (($h ^ ord($s[$i])) * 0x01000193) & 0xFFFFFFFF;
        }

        return $h;
    }

    private static function segmentDistance(float $px, float $pz, float $ax, float $az, float $bx, float $bz): float
    {
        $dx = $bx - $ax;
        $dz = $bz - $az;
        $len2 = $dx * $dx + $dz * $dz;
        $t = $len2 > 0 ? max(0.0, min(1.0, (($px - $ax) * $dx + ($pz - $az) * $dz) / $len2)) : 0.0;

        return hypot($px - ($ax + $t * $dx), $pz - ($az + $t * $dz));
    }

    /** @return array{minCastSec:int,maxCastSec:int,cooldownSec:int} */
    public function fishing(): array
    {
        /** @var array{minCastSec:int,maxCastSec:int,cooldownSec:int} $rules */
        $rules = Json::arr($this->read('economy/lab-trade.json')['fishing'] ?? null);

        return $rules;
    }

    public function coastGuard(): CoastGuard
    {
        if (null !== $this->coast) {
            return $this->coast;
        }
        $manifest = $this->manifest();
        $bounds = Json::arr($manifest['bounds'] ?? null);
        $file = $this->path('world/mediterranean/'.Json::str($manifest['collisionIndex'] ?? null));

        return $this->coast = new CoastGuard($file, [
            'minX' => Json::float($bounds['minX'] ?? null),
            'maxX' => Json::float($bounds['maxX'] ?? null),
            'minZ' => Json::float($bounds['minZ'] ?? null),
            'maxZ' => Json::float($bounds['maxZ'] ?? null),
        ], $this->tuning()->edgeMarginM);
    }

    public function planner(): Planner
    {
        return new Planner($this->tuning(), $this->voyage(), $this->coastGuard());
    }

    /** @return array<string, mixed> */
    private function manifest(): array
    {
        return $this->read('world/mediterranean/manifest.json');
    }

    /** @return array<string, mixed> */
    private function read(string $relative): array
    {
        if (!isset($this->files[$relative])) {
            /** @var array<string, mixed> $data */
            $data = SharedData::json($this->path($relative));
            $this->files[$relative] = $data;
        }

        return $this->files[$relative];
    }

    private function path(string $relative): string
    {
        return rtrim($this->sharedDataDir, '/').'/'.$relative;
    }
}
