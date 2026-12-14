<?php

declare(strict_types=1);

namespace App\Movement;

/**
 * Reads the movement inputs from shared/data: hull catalogue, voyage constants, sea-state
 * factors, movement tuning, the lab forecast, the chart manifest and coastlines. Parsed files
 * are kept for the life of the object.
 */
final class MovementData
{
    /** @var array<string, array<string, mixed>> */
    private array $files = [];

    private ?CoastGuard $coast = null;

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
            array_map(Json::float(...), Json::arr($weather['passageSpeedFactor'] ?? null)),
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

    public function hull(string $id): ?Hull
    {
        if (1 !== preg_match('/^[a-z0-9-]{1,64}$/', $id) || !is_file($this->path('ships/'.$id.'.json'))) {
            return null;
        }
        $h = $this->read('ships/'.$id.'.json');
        if (($h['id'] ?? null) !== $id) {
            return null;
        }
        $polar = Json::arr($h['polar'] ?? null);

        return new Hull(
            $id,
            Json::float($h['massEmptyKg'] ?? null),
            Json::float($h['cargoCapacityKg'] ?? null),
            Json::float($h['rowingSpeedMs'] ?? null),
            Json::float($h['maxSpeedMs'] ?? null),
            Json::float($h['accelTimeSec'] ?? null),
            Json::float($h['coastTimeSec'] ?? null),
            Json::float($h['maxYawRateRadS'] ?? null),
            Json::floats($polar['twaDeg'] ?? null),
            Json::floats($polar['speedFactor'] ?? null),
            // Leave room to turn a loaded hull in the illustrative 1:4 shallows.
            ceil(hypot(Json::float($h['lengthM'] ?? null), Json::float($h['beamM'] ?? null)) / 2 + 4 * Json::float($h['draftLoadedM'] ?? null)),
        );
    }

    public function canAnchor(Pose $pose, string $hull): bool
    {
        $bow = Json::float($this->read('ships/'.$hull.'.json')['lengthM'] ?? null) / 2;
        $x = $pose->x + sin($pose->h) * $bow;
        $z = $pose->z + cos($pose->h) * $bow;
        $max = Json::float($this->read('sailing/anchor.json')['maxDepthM'] ?? null);

        return null === $this->coastGuard()->check($x, $z) && $this->coastGuard()->clearance($x, $z, 4 * $max + 1) <= 4 * $max;
    }

    public function onBank(Pose $pose, string $port, int $ms): bool
    {
        $spots = Json::arr($this->read('world/mediterranean/banks.json')[$port] ?? []);
        if (!$spots) {
            return false;
        }
        $p = Json::arr($spots[intdiv($ms, 86400000) % count($spots)]);

        return hypot($pose->x - Json::float($p['x'] ?? null), $pose->z - Json::float($p['z'] ?? null)) <= 100;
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
            $raw = @file_get_contents($this->path($relative));
            if (false === $raw) {
                throw new \RuntimeException(\sprintf('Cannot read shared data file "%s".', $relative));
            }
            $this->files[$relative] = Json::decode($raw);
        }

        return $this->files[$relative];
    }

    private function path(string $relative): string
    {
        return rtrim($this->sharedDataDir, '/').'/'.$relative;
    }
}
