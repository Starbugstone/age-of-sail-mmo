<?php

declare(strict_types=1);

namespace App\Market;

use App\Movement\MovementData;
use App\Movement\Pose;

/**
 * Independent of merchant calls and player nets. Every trip ends on a market tick.
 *
 * @phpstan-import-type FishingGround from MovementData
 */
final class FishingBoats
{
    /** @var array<string,array{period:int,phase:int,legSec:int,ground:string,paths:non-empty-list<non-empty-list<array{int,int}>>}> */
    private array $boats;
    /** @var array<string,FishingGround|null> */
    private array $marks = [];

    public function __construct(string $sharedDataDir, private readonly MovementData $data)
    {
        $this->boats = json_decode((string) file_get_contents($sharedDataDir.'/world/mediterranean/fishing-boats.json'), true, 16, \JSON_THROW_ON_ERROR);
    }

    public function serves(string $port): bool
    {
        return isset($this->boats[$port]);
    }

    public function landing(string $port, int $tick, int $returnMs): int
    {
        $boat = $this->boats[$port] ?? null;
        if (!$boat || ($tick - $boat['phase']) % $boat['period']) {
            return 0;
        }
        $leg = $boat['legSec'] * 1000;
        $soak = $this->data->fishing()['maxCastSec'] * 1000;
        $cast = $returnMs - $leg - $soak;
        $departure = $cast - $leg;
        if ($departure < 0) {
            return 0;
        }
        $mark = intdiv($departure, 86400000) % count($boat['paths']);
        $path = $boat['paths'][$mark];
        [$x, $z] = $path[array_key_last($path)];
        $ground = $this->marks[$port.'/'.$mark] ??= $this->data->fishingGroundAt(new Pose($x, $z, 0, 0), $port, $departure);
        if (!$ground || $ground['id'] !== $boat['ground'] || !$this->data->isLampOpen($ground, $cast)) {
            return 0;
        }

        return $this->data->catchUnits($ground, $soak, $this->data->feedingBout($ground, $cast));
    }
}
