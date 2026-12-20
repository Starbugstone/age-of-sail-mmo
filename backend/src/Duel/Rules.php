<?php

declare(strict_types=1);

namespace App\Duel;

use App\Movement\ChallengeWaters;
use App\Movement\Json;
use App\Movement\MovementData;
use App\Movement\Sailing;
use App\Shipyard\Guns;

/**
 * @phpstan-type Round array{station:int,dueMs:int,x:float,z:float,damage:int,hitX?:float,hitZ?:float}
 * @phpstan-type Aim array{side:string,rangeM:float,maxRangeM:int,errorDeg:float,bears:bool,ready:int,reloadMs:int,rounds:list<Round>}
 */
final class Rules
{
    /** @var array<string,int> */
    public readonly array $duel;
    /** @var array<string,int> */
    public readonly array $npc;
    /** @var array{layDegrees:int,rippleSec:float,flightMps:int} */
    private readonly array $gunnery;

    public function __construct(
        string $sharedDataDir,
        public readonly ChallengeWaters $waters,
        public readonly Guns $guns,
        public readonly MovementData $data,
    ) {
        $this->duel = array_map(static fn (mixed $n): int => Json::int($n), Json::decode((string) file_get_contents($sharedDataDir.'/pve/duel.json')));
        $this->npc = array_map(static fn (mixed $n): int => Json::int($n), Json::decode((string) file_get_contents($sharedDataDir.'/pve/npc-combat.json')));
        if ($this->npc['decisionMs'] < $this->duel['pollMs'] || $this->npc['fightMs'] > $this->duel['fightMs']
            || $this->npc['warningMs'] < $this->npc['decisionMs'] || $this->npc['clearanceM'] >= $this->npc['engageM']
            || $this->npc['retreatHull'] >= $this->duel['hull'] || $this->npc['gunPairs'] > 4 || min($this->npc) < 1) {
            throw new \LogicException('Invalid NPC combat settings.');
        }
        $guns = Json::decode((string) file_get_contents($sharedDataDir.'/pve/gunnery.json'));
        $this->gunnery = [
            'layDegrees' => Json::int($guns['layDegrees']),
            'rippleSec' => Json::float($guns['rippleSec']),
            'flightMps' => Json::int($guns['flightMps']),
        ];
    }

    /**
     * Both the private sight and the actual order use this solution. At firing, each
     * station leads the other ship along its accepted course, up to its lay limit.
     *
     * @return Aim
     */
    public function aim(Duelist $ship, Duelist $target, int $now): array
    {
        $a = $ship->plan->evaluate($now);
        $b = $target->plan->evaluate($now);
        $rangeM = hypot($b->x - $a->x, $b->z - $a->z);
        $bearing = atan2($b->x - $a->x, $b->z - $a->z);
        $port = sin($bearing - $a->h) < 0;
        $side = $port ? 'port' : 'starboard';
        $beam = $a->h + ($port ? -M_PI_2 : M_PI_2);
        $errorDeg = rad2deg(Sailing::angleDelta($beam, $bearing));
        $battery = $this->guns->battery($ship->hullId, $ship->refits);
        $maxRangeM = $battery ? max(array_column($battery, 'rangeM')) : 0;
        $ammo = $ship->reserve + $ship->pairs * $this->duel['roundsPerPair'];
        $inRange = $loaded = [];
        $reloadMs = -1;
        foreach ($battery as $station => $gun) {
            if ($rangeM > $gun['rangeM']) {
                continue;
            }
            $inRange[$station] = $gun;
            $wait = max(0, ($ship->reload[$side.$station] ?? 0) - $now);
            $reloadMs = $reloadMs < 0 ? $wait : min($reloadMs, $wait);
            if (!$wait && count($loaded) < $ammo) {
                $loaded[$station] = $gun;
            }
        }

        // Even while loading, give the helm a useful prediction for this bearing.
        $ready = count($loaded);
        $bears = (bool) $inRange && abs($errorDeg) <= $this->duel['fireArcDeg'];
        $rounds = [];
        $hull = $this->data->hull($target->hullId, $target->refits) ?? throw new \LogicException('Unknown duel hull.');
        $lay = deg2rad($this->gunnery['layDegrees']);
        foreach ($loaded ?: $inRange as $station => $gun) {
            $flight = $rangeM / $this->gunnery['flightMps'] + count($rounds) * $this->gunnery['rippleSec'];
            $dueMs = $now + max(1, (int) ceil(1000 * $flight));
            $to = $target->plan->evaluate($dueMs);
            $dx = $to->x - $a->x;
            $dz = $to->z - $a->z;
            $angle = $beam + max(-$lay, min($lay, Sailing::angleDelta($beam, atan2($dx, $dz))));
            $contact = Broadside::contact($a, $angle, $to, $hull);
            $hit = $contact <= $gun['rangeM'];
            $bears = $bears && $hit;
            $length = $hit ? $contact : min($gun['rangeM'], hypot($dx, $dz));
            $x = $a->x + $length * sin($angle);
            $z = $a->z + $length * cos($angle);
            $round = ['station' => $station, 'dueMs' => $dueMs, 'x' => $x, 'z' => $z, 'damage' => $hit ? $gun['damage'] : 0];
            if ($hit) {
                // Use the defender's centre and heading at this round's arrival.
                // A delayed hit can then follow the same part of the rendered hull.
                $sin = sin($to->h);
                $cos = cos($to->h);
                $round['hitX'] = ($x - $to->x) * $cos - ($z - $to->z) * $sin;
                $round['hitZ'] = ($x - $to->x) * $sin + ($z - $to->z) * $cos;
            }
            $rounds[] = $round;
        }
        if (!$ready) {
            $rounds = [];
        }

        return compact('side', 'rangeM', 'maxRangeM', 'errorDeg', 'bears', 'ready', 'reloadMs', 'rounds');
    }
}
