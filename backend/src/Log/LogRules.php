<?php

declare(strict_types=1);

namespace App\Log;

use App\Market\RegionalEvents;
use App\World\SharedData;
use App\World\WorldMap;

/**
 * What a deed adds to a captain's log, which goals it completes and what they are worth
 * (docs/captains-log.md). Mirrors frontend/apps/ocean-lab/src/atlas/captainLog/logRules.ts;
 * both pin shared/data/captain/log-parity.json. Renown is prestige: no other rule reads it.
 *
 * @phpstan-import-type Entry from LogState
 *
 * @phpstan-type Deed array{type:string,id?:string,good?:string,profit?:?int,units?:int,ground?:string,ship?:int,action?:string,reputation?:int,silver?:int}
 * @phpstan-type Sight array{placeM:int,landmarkM:int,speciesM:int,clearOfPortM:int,nightBelowDeg:int,underWayKn:int}
 */
final class LogRules
{
    private const DAY_MS = 86_400_000;
    private const HAILED_KEPT = 20;
    private const SETS = [
        'ports' => 'port', 'landmarks' => 'landmark', 'places' => 'place', 'species' => 'species',
        'outposts' => 'outpost', 'goods' => 'good', 'groundKinds' => 'ground',
    ];

    /** @var Sight */
    public readonly array $sight;
    /** @var list<array{id:string,measure:string,target:int,renown:int}> */
    private readonly array $goals;
    /** @var array<string,int> */
    private readonly array $worth;
    private readonly int $hailAgainMs;
    /** @var array<string,true> */
    private readonly array $species;
    /** @var array<string,array{x:float|int,z:float|int}> */
    private readonly array $places;
    private readonly RegionalEvents $regions;
    /** @var array<string,true>|null */
    private ?array $greatPorts = null;

    public function __construct(string $sharedDataDir, private readonly WorldMap $world)
    {
        /** @var array{sight:Sight,goals:list<array{id:string,measure:string,target:int,renown:int}>,renown:array<string,int>,hailAgainMs:int,species:list<string>} $data */
        $data = SharedData::json($sharedDataDir.'/captain/log.json');
        /** @var array{places:list<array{id:string,pos:array{x:float|int,z:float|int}}>} $map */
        $map = SharedData::json($sharedDataDir.'/world/mediterranean/points-of-interest.json');
        $this->sight = $data['sight'];
        $this->goals = $data['goals'];
        $this->worth = $data['renown'];
        $this->hailAgainMs = $data['hailAgainMs'];
        $this->species = array_fill_keys($data['species'], true);
        $this->places = array_column($map['places'], 'pos', 'id');
        $this->regions = new RegionalEvents($sharedDataDir);
    }

    /** @return array<string,array{x:float|int,z:float|int}> the named places of the coast, by id */
    public function places(): array
    {
        return $this->places;
    }

    /**
     * Applies one deed and returns what was newly written, goals last.
     *
     * @param Deed $deed
     *
     * @return list<Entry>
     */
    public function record(LogState $log, array $deed, int $at, ?string $near): array
    {
        $fresh = [];
        $write = static function (string $kind, string $id) use ($log, $at, $near, &$fresh): void {
            if (!$log->has($kind, $id)) {
                $fresh[] = $log->entries[$kind.':'.$id] = ['kind' => $kind, 'id' => $id, 'at' => $at, 'near' => $near];
            }
        };
        $id = $deed['id'] ?? '';
        switch ($deed['type']) {
            case 'sail':
                $log->counters['sailed'] = 1;
                break;
            case 'night':
                // Noon to noon, so one night never counts twice.
                $day = intdiv($at - intdiv(self::DAY_MS, 2), self::DAY_MS);
                if (($log->counters['nightDay'] ?? null) !== $day) {
                    $log->counters['nightDay'] = $day;
                    self::add($log, 'nights');
                }
                break;
            case 'kraken':
                self::add($log, 'kraken');
                break;
            case 'port':
                $write('port', $id);
                break;
            case 'landmark':
                if ($this->isGreatPort($id)) {
                    $write('landmark', $id);
                }
                break;
            case 'place':
                if (isset($this->places[$id])) {
                    $write('place', $id);
                }
                break;
            case 'species':
                if (isset($this->species[$id])) {
                    $write('species', $id);
                }
                break;
            case 'patron':
                $write('patron', $id);
                break;
            case 'outpost':
                $write('outpost', $id);
                // no break: provisions landed are goods sold
            case 'sale':
                $write('good', $deed['good'] ?? '');
                $profit = $deed['profit'] ?? 0;
                if ($profit > 0) {
                    self::add($log, 'profitable');
                    self::add($log, 'profitMinor', $profit);
                    self::best($log, 'bestProfitMinor', $profit);
                }
                break;
            case 'catch':
                $units = $deed['units'] ?? 0;
                if ($units > 0) {
                    self::add($log, 'catches');
                    self::add($log, 'fishUnits', $units);
                    $write('ground', $deed['ground'] ?? '');
                }
                break;
            case 'hail':
                $ship = $deed['ship'] ?? 0;
                $log->hailed = array_values(array_filter($log->hailed, fn (array $h): bool => $at - $h['at'] < $this->hailAgainMs));
                if (!\in_array($ship, array_column($log->hailed, 'ship'), true)) {
                    $log->hailed = \array_slice([...$log->hailed, ['ship' => $ship, 'at' => $at]], -self::HAILED_KEPT);
                    self::add($log, 'hails');
                }
                break;
            case 'signal':
                $action = $deed['action'] ?? '';
                self::add($log, $action);
                self::best($log, 'esteem', $deed['reputation'] ?? 0);
                self::best($log, 'infamy', -($deed['reputation'] ?? 0));
                $silver = $deed['silver'] ?? 0;
                if ($silver > 0 && \in_array($action, ['menace', 'inform'], true)) {
                    self::add($log, 'plunderMinor', $silver);
                }
                break;
            default:
                throw new \LogicException('Unknown deed '.$deed['type'].'.');
        }
        foreach ($this->goals as $goal) {
            if (!$log->has('goal', $goal['id']) && $this->measured($log, $goal['measure']) >= $goal['target']) {
                $write('goal', $goal['id']);
            }
        }

        return $fresh;
    }

    public function measured(LogState $log, string $measure): int
    {
        $kind = self::SETS[$measure] ?? (\in_array($measure, ['greatPorts', 'regions'], true) ? 'port' : null);
        if (null === $kind) {
            return $log->counters[$measure] ?? 0;
        }
        $ids = [];
        foreach ($log->entries as $entry) {
            if ($kind === $entry['kind']) {
                $ids[] = $entry['id'];
            }
        }

        return \count(match ($measure) {
            'greatPorts' => array_filter($ids, fn (string $id): bool => $this->isGreatPort($id)),
            'regions' => array_unique(array_filter(array_map(fn (string $id): ?string => $this->regions->region($id), $ids))),
            default => $ids,
        });
    }

    /** Never stored: the log itself says what it is worth. */
    public function renown(LogState $log): int
    {
        $goals = array_column($this->goals, 'renown', 'id');
        $sum = 0;
        foreach ($log->entries as ['kind' => $kind, 'id' => $id]) {
            $sum += match ($kind) {
                'goal' => $goals[$id] ?? 0,
                'port' => $this->worth[$this->isGreatPort($id) ? 'greatPort' : 'port'],
                default => $this->worth[$kind] ?? 0,
            };
        }

        return $sum;
    }

    public function isGreatPort(string $id): bool
    {
        $this->greatPorts ??= array_fill_keys(array_keys(array_filter($this->world->settlements(), static fn (array $port): bool => 1 === $port['rank'])), true);

        return isset($this->greatPorts[$id]);
    }

    private static function add(LogState $log, string $counter, int $by = 1): void
    {
        $log->counters[$counter] = ($log->counters[$counter] ?? 0) + $by;
    }

    private static function best(LogState $log, string $counter, int $value): void
    {
        if ($value > ($log->counters[$counter] ?? 0)) {
            $log->counters[$counter] = $value;
        }
    }
}
