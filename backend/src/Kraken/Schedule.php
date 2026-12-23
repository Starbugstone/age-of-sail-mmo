<?php

declare(strict_types=1);

namespace App\Kraken;

use App\Movement\Json;
use App\World\SharedData;
use Symfony\Component\DependencyInjection\Attribute\Autowire;

/**
 * @phpstan-type Area array{name:string,x:int,z:int}
 * @phpstan-type Window array{name:string,x:int,z:int,startsMs:int,endsMs:int,radiusM:int,maxParticipants:int,rewardSilver:int,rewardPerExtraSilver:int}
 */
final class Schedule
{
    /** @var array{periodMs:int,restMs:int,rumourRadiusM:int,encounterPollMs:int,maxParticipants:int,maxFightMs:int,strengthPerExtra:int,rewardSilver:int,rewardPerExtraSilver:int,roundsPerPair:int,haunts:non-empty-list<non-empty-list<Area>>} */
    public readonly array $rules;

    /** @var array{choreography:array{cycleMs:int,impactMs:int,plungeMs:int,exposedMs:int,diveMs:int,wrist:array{x:float,z:float}},strength:int,clearanceM:int,escapeRadiusM:int,ship:array{hull:int,repairs:int,patch:int,repairSec:int,braceSec:int,braceRecoverySec:int},attacks:array<string,array{warningSec:int,damage:int,radiusM:int}>,gripSec:int,fury:array{threshold:float,extraDamage:int,shorterWarningSec:int}} */
    public readonly array $fight;

    /** @var array{layDegrees:int,rippleSec:float,flightMps:int} */
    public readonly array $gunnery;

    public readonly float $groundScale;

    public function __construct(string $sharedDataDir, #[Autowire('%env(MARKET_EVENT_SEED)%')] private readonly string $seed = '')
    {
        /** @var array{periodMs:int,restMs:int,rumourRadiusM:int,encounterPollMs:int,maxParticipants:int,maxFightMs:int,strengthPerExtra:int,rewardSilver:int,rewardPerExtraSilver:int,roundsPerPair:int,haunts:non-empty-list<non-empty-list<Area>>} $rules */
        $rules = SharedData::json($sharedDataDir.'/pve/kraken-online.json');
        $this->rules = $rules;
        /** @var array{choreography:array{cycleMs:int,impactMs:int,plungeMs:int,exposedMs:int,diveMs:int,wrist:array{x:float,z:float}},strength:int,clearanceM:int,escapeRadiusM:int,ship:array{hull:int,repairs:int,patch:int,repairSec:int,braceSec:int,braceRecoverySec:int},attacks:array<string,array{warningSec:int,damage:int,radiusM:int}>,gripSec:int,fury:array{threshold:float,extraDamage:int,shorterWarningSec:int}} $fight */
        $fight = SharedData::json($sharedDataDir.'/pve/kraken.json');
        $this->fight = $fight;
        /** @var array{layDegrees:int,rippleSec:float,flightMps:int} $gunnery */
        $gunnery = SharedData::json($sharedDataDir.'/pve/gunnery.json');
        $this->gunnery = $gunnery;
        $this->groundScale = Json::float(SharedData::json($sharedDataDir.'/sailing/voyage.json')['groundScale']);
        $r = $this->rules;
        if ($r['maxParticipants'] < 1 || $r['maxParticipants'] > 12 || $r['maxFightMs'] < 30000 || $r['maxFightMs'] > 1200000
            || $r['encounterPollMs'] < 1000 || $r['encounterPollMs'] > 2000 || $r['roundsPerPair'] < 4
            || min($r['rewardSilver'], $r['rewardPerExtraSilver'], $r['strengthPerExtra']) < 0 || max($r['rewardSilver'], $r['rewardPerExtraSilver'], $r['strengthPerExtra']) > 10000
            || $r['restMs'] < 0 || $r['periodMs'] < 2 * max($r['maxFightMs'], $r['restMs']) || $r['periodMs'] % count($r['haunts'])) {
            throw new \UnexpectedValueException('Invalid encounter limits.');
        }
    }

    /**
     * Each Kraken keeps to its own waters and moves on when its stay ends. The
     * stays are staggered, so their start times are unique and one id is enough.
     *
     * @return Window
     */
    public function window(int $slot, int $kraken = 0): array
    {
        $r = $this->rules;
        $starts = $slot * $r['periodMs'] + $kraken * intdiv($r['periodMs'], count($r['haunts']));
        $waters = $r['haunts'][$kraken];
        /** @var Area $area */
        $area = $waters[($slot + crc32('kraken.waters.'.$kraken.'.'.$this->seed)) % count($waters)];

        return $area + [
            'startsMs' => $starts, 'endsMs' => $starts + $r['periodMs'],
            'radiusM' => $this->fight['escapeRadiusM'], 'maxParticipants' => $r['maxParticipants'], 'rewardSilver' => $r['rewardSilver'], 'rewardPerExtraSilver' => $r['rewardPerExtraSilver'],
        ];
    }

    /**
     * Every Kraken is somewhere at any moment.
     *
     * @return non-empty-list<Window>
     */
    public function open(int $now): array
    {
        $period = $this->rules['periodMs'];
        $open = [];
        foreach (array_keys($this->rules['haunts']) as $kraken) {
            $open[] = $this->window(intdiv($now - $kraken * intdiv($period, count($this->rules['haunts'])), $period), $kraken);
        }

        return $open;
    }

    /** @return Window|null */
    public function near(float $x, float $z, int $now): ?array
    {
        foreach ($this->open($now) as $window) {
            if (hypot($x - $window['x'], $z - $window['z']) <= $this->rules['rumourRadiusM']) {
                return $window;
            }
        }

        return null;
    }

    /** @param Window $window */
    public static function rumour(array $window): string
    {
        return sprintf('A Kraken is hunting in the %s until %s UTC. Check the chart before you sail.', $window['name'], gmdate('H:i', intdiv($window['endsMs'], 1000)));
    }
}
