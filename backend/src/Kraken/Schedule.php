<?php

declare(strict_types=1);

namespace App\Kraken;

use App\Movement\Json;
use App\World\SharedData;
use Symfony\Component\DependencyInjection\Attribute\Autowire;

/**
 * @phpstan-type Area array{name:string,x:int,z:int}
 * @phpstan-type Window array{name:string,x:int,z:int,startsMs:int,endsMs:int,announcedMs:int,radiusM:int,maxParticipants:int,rewardSilver:int,rewardPerExtraSilver:int}
 */
final class Schedule
{
    /** @var array{periodMs:int,durationMs:int,announceLeadMs:int,rumourRadiusM:int,encounterPollMs:int,maxParticipants:int,maxFightMs:int,strengthPerExtra:int,rewardSilver:int,rewardPerExtraSilver:int,roundsPerPair:int,areas:non-empty-list<Area>} */
    public readonly array $rules;

    /** @var array{choreography:array{cycleMs:int,impactMs:int,plungeMs:int,exposedMs:int,diveMs:int,wrist:array{x:float,z:float}},strength:int,clearanceM:int,escapeRadiusM:int,ship:array{hull:int,repairs:int,patch:int,repairSec:int,braceSec:int,braceRecoverySec:int},attacks:array<string,array{warningSec:int,damage:int,radiusM:int}>,gripSec:int,fury:array{threshold:float,extraDamage:int,shorterWarningSec:int}} */
    public readonly array $fight;

    /** @var array{layDegrees:int,rippleSec:float,flightMps:int} */
    public readonly array $gunnery;

    public readonly float $groundScale;

    public function __construct(string $sharedDataDir, #[Autowire('%env(MARKET_EVENT_SEED)%')] private readonly string $seed = '')
    {
        /** @var array{periodMs:int,durationMs:int,announceLeadMs:int,rumourRadiusM:int,encounterPollMs:int,maxParticipants:int,maxFightMs:int,strengthPerExtra:int,rewardSilver:int,rewardPerExtraSilver:int,roundsPerPair:int,areas:non-empty-list<Area>} $rules */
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
            || $r['announceLeadMs'] + $r['durationMs'] + 3600000 > $r['periodMs'] || $r['durationMs'] < $r['maxFightMs']) {
            throw new \UnexpectedValueException('Invalid encounter limits or overlapping announcements.');
        }
    }

    /** @return Window */
    public function window(int $slot): array
    {
        $r = $this->rules;
        $starts = $slot * $r['periodMs'] + (crc32('kraken.hour.'.$slot.'.'.$this->seed) % 2) * 3600000;
        /** @var Area $area */
        $area = $r['areas'][crc32('kraken.area.'.$slot.'.'.$this->seed) % count($r['areas'])];

        return $area + [
            'startsMs' => $starts, 'endsMs' => $starts + $r['durationMs'], 'announcedMs' => $starts - $r['announceLeadMs'],
            'radiusM' => $this->fight['escapeRadiusM'], 'maxParticipants' => $r['maxParticipants'], 'rewardSilver' => $r['rewardSilver'], 'rewardPerExtraSilver' => $r['rewardPerExtraSilver'],
        ];
    }

    /** @return Window|null */
    public function visible(int $now): ?array
    {
        $slot = intdiv($now, $this->rules['periodMs']);
        $window = $this->window($slot);
        if ($now >= $window['endsMs']) {
            $window = $this->window($slot + 1);
        }

        return $now >= $window['announcedMs'] ? $window : null;
    }

    public function rumour(float $x, float $z, int $now): ?string
    {
        $window = $this->visible($now);
        if (!$window || hypot($x - $window['x'], $z - $window['z']) > $this->rules['rumourRadiusM']) {
            return null;
        }
        $tomorrow = intdiv($window['startsMs'], 86400000) > intdiv($now, 86400000);
        $when = $now < $window['startsMs'] ? ($tomorrow ? 'tomorrow from ' : 'from ').gmdate('H:i', intdiv($window['startsMs'], 1000)) : 'now';

        return sprintf('Kraken sighting in the %s, %s until %s UTC. Check the chart before you sail.', $window['name'], $when, gmdate('H:i', intdiv($window['endsMs'], 1000)));
    }
}
