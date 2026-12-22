<?php

declare(strict_types=1);

namespace App\Market;

use App\Movement\Pose;

/**
 * Forts, towers, lights, monasteries and works that take provisions (docs/economy.md#outpost-provisions).
 * Pure rules over shared data, mirrored by frontend/apps/ocean-lab/src/atlas/outposts.ts.
 *
 * @phpstan-import-type Line from MarketRules
 *
 * @phpstan-type Crew array{name:string,people?:int,peoplePerSize2?:int,storePer100:array<string,int>}
 * @phpstan-type Outpost array{id:string,name:string,kind:string,crew:string,people:int,pos:array{x:int|float,z:int|float},approach:array{x:int|float,z:int|float}}
 * @phpstan-type Data array{rangeM:int,storeDays:int,premiumPercent:int,swingPercent:int,leanPercent:array{from:int,spread:int},crews:array<string,Crew>,kinds:array<string,string>,crewAt:array<string,string>,peopleAt:array<string,int>,withoutWine:array{instead:string,at:list<string>},closed:array<string,string>}
 * @phpstan-type Place array{id:string,name:string,kind:string,size:int|float,town?:string,pos:array{x:int|float,z:int|float},approach:array{x:int|float,z:int|float}}
 */
final class OutpostRules
{
    /** @var Data */
    private array $data;
    /** @var array<string,Outpost> */
    private array $outposts = [];
    private int $stepCapPercent;

    public function __construct(string $sharedDataDir, private readonly MarketRules $market)
    {
        /** @var Data $data */
        $data = self::read($sharedDataDir.'/economy/outposts.json');
        $this->data = $data;
        $this->stepCapPercent = self::read($sharedDataDir.'/economy/coastal-markets.json')['stepCapPercent'];
        /** @var list<Place> $places */
        $places = self::read($sharedDataDir.'/world/mediterranean/points-of-interest.json')['places'];
        foreach ($places as $place) {
            $crew = $data['crewAt'][$place['id']] ?? $data['kinds'][$place['kind']] ?? null;
            // A light or fort drawn as part of a port town is supplied through that port.
            if (null === $crew || isset($place['town'])) {
                continue;
            }
            $rule = $data['crews'][$crew];
            $people = $data['peopleAt'][$place['id']] ?? $rule['people'] ?? intdiv((int) $place['size'] ** 2 * ($rule['peoplePerSize2'] ?? 0), 100);
            $this->outposts[$place['id']] = ['id' => $place['id'], 'name' => $place['name'], 'kind' => $place['kind'], 'crew' => $rule['name'], 'people' => $people, 'pos' => $place['pos'], 'approach' => $place['approach']];
        }
    }

    /** @return array<string,mixed> */
    private static function read(string $file): array
    {
        /** @var array<string,mixed> */
        return json_decode((string) file_get_contents($file), true, 32, \JSON_THROW_ON_ERROR);
    }

    /** @return Outpost|null null for a port, a place nobody lives in, or an unknown id */
    public function find(string $id): ?array
    {
        return $this->outposts[$id] ?? null;
    }

    /** @return array<string,Outpost> every outpost, closed ones included */
    public function all(): array
    {
        return $this->outposts;
    }

    /** Why the place turns every ship away, or null when it takes provisions. */
    public function closed(string $id): ?string
    {
        return $this->data['closed'][$id] ?? null;
    }

    /**
     * Close enough to lie off and send the boat in: measured to the landing water or to the place
     * itself, whichever is nearer.
     *
     * @param Outpost $outpost
     */
    public function inReach(array $outpost, Pose $pose): bool
    {
        $metres = min(
            hypot($pose->x - $outpost['approach']['x'], $pose->z - $outpost['approach']['z']),
            hypot($pose->x - $outpost['pos']['x'], $pose->z - $outpost['pos']['z']),
        );

        return $metres < $this->data['rangeM'];
    }

    /**
     * What the people buy, in store order. The store holds twice the target, as a market's does;
     * `flow` is 0 because an outpost only eats.
     *
     * @param Outpost $outpost
     *
     * @return array<string,Line>
     */
    public function lines(array $outpost): array
    {
        $store = $this->data['crews'][$this->data['crewAt'][$outpost['id']] ?? $this->data['kinds'][$outpost['kind']]]['storePer100'];
        $sober = \in_array($outpost['id'], $this->data['withoutWine']['at'], true);
        $lines = [];
        foreach ($store as $good => $per100) {
            $good = $sober && 'wine' === $good ? $this->data['withoutWine']['instead'] : $good;
            $target = max(2, intdiv($outpost['people'] * $per100, 200));
            $lines[$good] = [
                'target' => $target,
                'value' => intdiv($this->market->baseMinor($good) * (100 + $this->data['premiumPercent']), 100),
                'flow' => 0,
                'swing' => min($this->data['swingPercent'], $this->stepCapPercent * $target),
            ];
        }

        return $lines;
    }

    /**
     * What the place keeps without the captain: its own supply boats never let a store fall lower,
     * and an outpost nobody has supplied stays here.
     *
     * @param Outpost $outpost
     * @param Line    $line
     */
    public function lean(array $outpost, string $good, array $line): int
    {
        $percent = $this->data['leanPercent']['from'] + array_sum(unpack('C*', $outpost['id'].$good) ?: []) % $this->data['leanPercent']['spread'];

        return intdiv(2 * $line['target'] * $percent, 100);
    }

    /**
     * A store after its people have eaten from tick $from to tick $to. Rations fall on fixed UTC
     * ticks, so the result does not depend on how often anybody looked or sold in between.
     *
     * @param Line $line
     */
    public function eaten(array $line, int $units, int $lean, int $from, int $to): int
    {
        $ticks = $this->data['storeDays'] * $this->market->tick(86400);
        $rations = static fn (int $tick): int => intdiv(2 * $line['target'] * $tick, $ticks);

        return max(min($units, $lean), $units - ($rations(max($from, $to)) - $rations($from)));
    }
}
