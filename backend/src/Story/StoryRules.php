<?php

declare(strict_types=1);

namespace App\Story;

use App\Log\LogRules;
use App\Market\RegionalEvents;
use App\World\SharedData;
use App\World\WorldMap;

/**
 * The stories' rules (docs/stories.md): what waits for a captain, what a choice does. Mirrors
 * frontend/apps/ocean-lab/src/atlas/story/storyRules.ts; both pin
 * shared/data/captain/stories/parity.json. Pure: time, place and means come in as arguments.
 *
 * @phpstan-import-type Offer from StoryState
 * @phpstan-import-type Thread from StoryState
 * @phpstan-import-type Done from StoryState
 *
 * @phpstan-type Goods array<string,int>
 * @phpstan-type Then array{id:string,port?:string,place?:string,afterH?:int,withinD?:int,missed?:string}
 * @phpstan-type End array{share?:int,text:string,standing?:int,gives?:array{silverMinor?:int,goods?:Goods},regard?:array{tone:string,words:string},knows?:list<string>,then?:Then,ornament?:string}
 * @phpstan-type Choice array{id:string,needs?:array{officer?:string,knows?:string},pays?:array{hours?:int,silverMinor?:int,standing?:int,goods?:Goods},ends:list<End>}
 * @phpstan-type Encounter array{id:string,at:'sea'|'quay',pool?:bool,when?:array{coasts?:list<string>,notPorts?:list<string>,offM?:array{int,int},night?:bool},choices:list<Choice>}
 * @phpstan-type Arc array{id:string,port:string,start:string}
 * @phpstan-type Pace array{stayMinutes:int,gapMinutes:array{int,int}}
 * @phpstan-type Config array{sea:array{clearM:int,aheadM:array{int,int},waterM:int,hailM:int,reachM:int,lostM:int,stayMinutes:int,gapMinutes:array{int,int}},quay:Pace,nightBelowDeg:int,findM:int,placeM:int,findKn:float,standingCap:int,budget:array{silverMinor:int,goodsMinor:int}}
 * @phpstan-type Ornament array{id:string,slot:string,code:int,free?:bool}
 * @phpstan-type Means array{silverMinor:int,hold:Goods,officers:list<string>}
 * @phpstan-type Outcome array{end:int,silverMinor:int,goods:Goods,standing:int}
 */
final class StoryRules
{
    private const MINUTE = 60_000;
    private const HOUR = 60 * self::MINUTE;
    private const DAY = 24 * self::HOUR;
    private const BEARINGS = [0, 0.4, -0.4, 0.9, -0.9, 1.5, -1.5];

    /** @var Config */
    public readonly array $config;
    /** @var array<string,Encounter> */
    private readonly array $encounters;
    /** @var list<Arc> */
    private readonly array $arcs;
    /** @var array<string,Ornament> */
    private readonly array $ornaments;
    /** @var list<string> */
    private readonly array $slots;
    /** @var array<string,string> coast => ornament */
    private readonly array $sets;
    /** @var list<string> */
    private readonly array $sights;
    /** @var array<string,array{pos:array{x:float|int,z:float|int},approach:array{x:float|int,z:float|int}}> */
    private readonly array $places;
    private readonly RegionalEvents $regions;
    /** @var array<string,list<string>>|null */
    private ?array $coasts = null;

    public function __construct(string $sharedDataDir, private readonly WorldMap $world, private readonly LogRules $log)
    {
        $dir = $sharedDataDir.'/captain/stories/';
        /** @var Config $config */
        $config = SharedData::json($dir.'rules.json');
        /** @var array{encounters:list<Encounter>} $sea */
        $sea = SharedData::json($dir.'sea.json');
        /** @var array{encounters:list<Encounter>} $quay */
        $quay = SharedData::json($dir.'quay.json');
        /** @var array{arcs:list<Arc>,encounters:list<Encounter>} $arcs */
        $arcs = SharedData::json($dir.'arcs.json');
        /** @var array{sets:array<string,array{ornament:string}>,finds:array<string,mixed>} $finds */
        $finds = SharedData::json($dir.'finds.json');
        /** @var array{slots:list<array{id:string}>,ornaments:list<Ornament>} $dress */
        $dress = SharedData::json($dir.'ornaments.json');
        /** @var array{places:list<array{id:string,pos:array{x:float|int,z:float|int},approach:array{x:float|int,z:float|int}}>} $map */
        $map = SharedData::json($sharedDataDir.'/world/mediterranean/points-of-interest.json');
        $this->config = $config;
        $this->encounters = array_column([...$sea['encounters'], ...$quay['encounters'], ...$arcs['encounters']], null, 'id');
        $this->arcs = $arcs['arcs'];
        $this->sets = array_column(array_map(static fn (string $id, array $set): array => [$id, $set['ornament']], array_keys($finds['sets']), $finds['sets']), 1, 0);
        $this->sights = array_keys($finds['finds']);
        $this->ornaments = array_column($dress['ornaments'], null, 'id');
        $this->slots = array_column($dress['slots'], 'id');
        $this->places = array_column($map['places'], null, 'id');
        $this->regions = new RegionalEvents($sharedDataDir);
    }

    /** FNV-1a over `seed:key`: one captain's fate for one question, however often it is asked. */
    public static function draw(int $seed, string $key): int
    {
        $h = 0x811C9DC5;
        foreach (str_split($seed.':'.$key) as $c) {
            $h = (($h ^ \ord($c)) * 0x01000193) & 0xFFFFFFFF;
        }

        return $h ^ ($h >> 15);
    }

    /** @param array{int,int} $range */
    private static function between(array $range, int $roll): int
    {
        return $range[0] + $roll % ($range[1] - $range[0] + 1);
    }

    /** @return array{string,float} */
    private function nearestPort(float $x, float $z): array
    {
        $best = ['', \INF];
        foreach ($this->world->settlements() as $id => $port) {
            $away = hypot($port['quay']['x'] - $x, $port['quay']['z'] - $z);
            if ($away < $best[1]) {
                $best = [$id, $away];
            }
        }

        return $best;
    }

    /** @return Choice|null */
    public function choice(string $encounter, string $choice): ?array
    {
        return array_column($this->encounters[$encounter]['choices'] ?? [], null, 'id')[$choice] ?? null;
    }

    /**
     * @param Done $done
     *
     * @return array{Choice,End}|null
     */
    private function told(array $done): ?array
    {
        $choice = $this->choice($done[0], $done[1]);

        return isset($choice['ends'][$done[2]]) ? [$choice, $choice['ends'][$done[2]]] : null;
    }

    /**
     * The fleet's opinion moved by stories so far. Bounded, so that no number of tales buys trust: the choices of all
     * its captains, in the order they were made, share the one limit.
     */
    public function standing(StoryState ...$captains): int
    {
        $sum = 0;
        $cap = $this->config['standingCap'];
        foreach ($this->moves(...$captains) as [, $points]) {
            $sum = max(-$cap, min($cap, $sum + $points));
        }

        return $sum;
    }

    /** @return list<array{int,int}> UTC ms and points of every choice that weighs on the standing, oldest first */
    public function moves(StoryState ...$captains): array
    {
        $moves = [];
        foreach ($captains as $s) {
            foreach ($s->done as $done) {
                [$choice, $end] = $this->told($done) ?? [[], []];
                if (0 !== $points = ($choice['pays']['standing'] ?? 0) + ($end['standing'] ?? 0)) {
                    $moves[] = [$done[3], $points];
                }
            }
        }
        // Choices of one millisecond go by their points, so that every captain of the fleet counts them alike.
        usort($moves, static fn (array $a, array $b): int => $a <=> $b);

        return $moves;
    }

    /** @return array<string,true> */
    public function ornaments(StoryState $s): array
    {
        $owned = array_fill_keys(array_keys(array_filter($this->ornaments, static fn (array $o): bool => $o['free'] ?? false)), true);
        foreach (array_filter(array_map(fn (array $done): ?array => $this->told($done), $s->done)) as [, $end]) {
            if (isset($end['ornament'])) {
                $owned[$end['ornament']] = true;
            }
        }
        foreach ($this->coasts() as $coast => $sights) {
            if ([] === array_diff($sights, array_keys($s->finds))) {
                $owned[$this->sets[$coast]] = true;
            }
        }

        return $owned;
    }

    /** @return array<string,list<string>> */
    private function coasts(): array
    {
        if (null === $this->coasts) {
            $coasts = array_fill_keys(array_keys($this->sets), []);
            foreach ($this->sights as $id) {
                $pos = $this->places[$id]['pos'] ?? null;
                $port = null === $pos ? $id : $this->nearestPort($pos['x'], $pos['z'])[0];
                $coasts[$this->regions->region($port) ?? throw new \LogicException('No coast for '.$id)][] = $id;
            }
            $this->coasts = $coasts;
        }

        return $this->coasts;
    }

    /**
     * What a ship shows of her captain's choices: one code per slot, 0 for the yard's own.
     *
     * @param array<array-key,mixed> $chosen slot => ornament id
     */
    public function dress(StoryState $s, array $chosen): string
    {
        $owned = $this->ornaments($s);
        $codes = [];
        foreach ($this->slots as $slot) {
            $id = $chosen[$slot] ?? null;
            unset($chosen[$slot]);
            if (null !== $id && (!\is_string($id) || !isset($owned[$id]) || $this->ornaments[$id]['slot'] !== $slot)) {
                throw StoryRefusal::of('ornament_unknown');
            }
            $codes[] = null === $id ? 0 : $this->ornaments[$id]['code'];
        }
        if ([] !== $chosen) {
            throw StoryRefusal::of('ornament_unknown');
        }

        return array_sum($codes) > 0 ? implode('.', $codes) : '';
    }

    /**
     * Lets go of an offer that is over and, when it is time, draws the next one.
     *
     * @param \Closure(int,int):bool $water whether a point is clear sea
     *
     * @return bool whether anything changed
     */
    public function offer(StoryState $s, int $seed, Situation $at, \Closure $water): bool
    {
        [$nearest, $away] = $this->nearestPort($at->x, $at->z);
        $port = $at->docked ?? $nearest;
        $kind = null === $at->docked ? 'sea' : 'quay';
        $sea = $this->config['sea'];
        $open = $s->open;
        $stays = null !== $open && $at->now <= $open['until'] && ('quay' === $open['at']
            ? null === $at->docked || $at->docked === $open['port']
            : null === $at->docked && hypot($at->x - $open['x'], $at->z - $open['z']) <= $sea['lostM']);
        $changed = null !== $open && !$stays;
        if ($changed) {
            $s->open = null;
        }
        if (($s->open['at'] ?? null) === $kind || $at->now < ('quay' === $kind ? $s->quayAt : $s->seaAt) || ('sea' === $kind && $away < $sea['clearM'])) {
            return $changed;
        }
        $pool = array_values(array_filter($this->encounters, fn (array $e): bool => $this->eligible($e, $s, $at, $port, $away)));
        if ([] === $pool) {
            return $changed;
        }
        $key = 'offer:'.$s->count;
        $mark = [(int) floor($at->x + 0.5), (int) floor($at->z + 0.5)];
        if ('sea' === $kind) {
            $ahead = self::between($sea['aheadM'], self::draw($seed, $key.':ahead'));
            $marks = array_map(static fn (float|int $turn): array => [
                (int) floor($at->x + sin($at->heading + $turn) * $ahead + 0.5),
                (int) floor($at->z + cos($at->heading + $turn) * $ahead + 0.5),
            ], self::BEARINGS);
            $marks = array_values(array_filter($marks, static fn (array $p): bool => $water($p[0], $p[1])));
            if ([] === $marks) {
                return $changed;
            }
            $mark = $marks[0];
        }
        $pace = $this->config[$kind];
        $gap = $at->now + self::between($pace['gapMinutes'], self::draw($seed, $key.':gap')) * self::MINUTE;
        ++$s->count;
        if ('quay' === $kind) {
            $s->quayAt = $gap;
        } else {
            $s->seaAt = $gap;
        }
        $s->open = [
            'id' => $pool[self::draw($seed, $key) % \count($pool)]['id'], 'at' => $kind, 'port' => $port,
            'x' => $mark[0], 'z' => $mark[1], 'until' => $at->now + $pace['stayMinutes'] * self::MINUTE,
        ];

        return true;
    }

    /** @param Encounter $e */
    private function eligible(array $e, StoryState $s, Situation $at, string $port, float $away): bool
    {
        if (!($e['pool'] ?? false) || $e['at'] !== (null === $at->docked ? 'sea' : 'quay') || $s->met($e['id'])) {
            return false;
        }
        $when = $e['when'] ?? [];

        return (!isset($when['coasts']) || \in_array($this->regions->region($port), $when['coasts'], true))
            && !\in_array($port, $when['notPorts'] ?? [], true)
            && (!isset($when['offM']) || ($away >= $when['offM'][0] && $away <= $when['offM'][1]))
            && (!($when['night'] ?? false) || $at->night);
    }

    /**
     * What a captain could open here and now: promises and next steps, an arc's first page, the draw.
     *
     * @return list<string>
     */
    public function waiting(StoryState $s, Situation $at): array
    {
        $here = [];
        foreach ($s->threads as $t) {
            if ($at->now < $t['from']) {
                continue;
            }
            if (null !== $t['until'] && $at->now > $t['until']) {
                if (null !== $at->docked && null !== $t['missed']) {
                    $here[] = $t['missed'];
                }
            } elseif (null !== $t['place']) {
                $pos = $this->places[$t['place']]['pos'];
                if (null === $at->docked && hypot($at->x - $pos['x'], $at->z - $pos['z']) <= $this->config['placeM']) {
                    $here[] = $t['id'];
                }
            } elseif (null !== $at->docked && (null === $t['port'] || $t['port'] === $at->docked)) {
                $here[] = $t['id'];
            }
        }
        foreach ($this->arcs as $arc) {
            if ($at->docked === $arc['port']) {
                $here[] = $arc['start'];
            }
        }
        $open = $s->open;
        if (null !== $open && $at->now <= $open['until'] && ('quay' === $open['at']
            ? $at->docked === $open['port']
            : null === $at->docked && hypot($at->x - $open['x'], $at->z - $open['z']) <= $this->config['sea']['reachM'])) {
            $here[] = $open['id'];
        }

        return array_values(array_filter($here, static fn (string $id): bool => !$s->met($id)));
    }

    /**
     * Hold needed at most, in units by good, whatever the end: asked before the draw, so that a
     * full hold tells nothing.
     *
     * @param Choice $choice
     *
     * @return Goods
     */
    public static function mostGoods(array $choice): array
    {
        $most = [];
        foreach ($choice['ends'] as $end) {
            foreach ($end['gives']['goods'] ?? [] as $id => $units) {
                $most[$id] = max($most[$id] ?? 0, $units);
            }
        }

        return $most;
    }

    /** @param Choice $choice */
    public static function endIndex(int $seed, string $encounter, array $choice): int
    {
        $roll = self::draw($seed, $encounter.':'.$choice['id']) % 100;
        foreach ($choice['ends'] as $i => $end) {
            $roll -= $end['share'] ?? 100;
            if ($roll < 0) {
                return $i;
            }
        }

        return 0;
    }

    /**
     * @param Means $means
     *
     * @return Outcome
     */
    public function choose(StoryState $s, int $seed, Situation $at, array $means, string $encounter, string $choiceId): array
    {
        $choice = $this->choice($encounter, $choiceId);
        if (null === $choice || !\in_array($encounter, $this->waiting($s, $at), true)) {
            throw StoryRefusal::of('story_gone');
        }
        if (!$this->allowed($choice, $s, $means['officers'])) {
            throw StoryRefusal::of('story_needs');
        }
        $pays = $choice['pays'] ?? [];
        $goods = [];
        foreach ($pays['goods'] ?? [] as $id => $units) {
            if (($means['hold'][$id] ?? 0) < $units) {
                throw StoryRefusal::of('story_short');
            }
            $goods[$id] = -$units;
        }
        if ($means['silverMinor'] < ($pays['silverMinor'] ?? 0)) {
            throw StoryRefusal::of('story_short');
        }
        $index = self::endIndex($seed, $encounter, $choice);
        $end = $choice['ends'][$index];
        foreach ($end['gives']['goods'] ?? [] as $id => $units) {
            $goods[$id] = ($goods[$id] ?? 0) + $units;
        }
        $drawn = $encounter === ($s->open['id'] ?? null) ? $s->open : null;
        $port = $at->docked ?? $drawn['port'] ?? $this->nearestPort($at->x, $at->z)[0];
        $before = $this->standing($s);
        $s->threads = array_values(array_filter($s->threads, static fn (array $t): bool => $t['id'] !== $encounter && $t['missed'] !== $encounter));
        if (isset($end['then'])) {
            $then = $end['then'];
            $where = $then['port'] ?? 'any';
            $s->threads[] = [
                'id' => $then['id'], 'port' => match ($where) {
                    'any' => null, 'here' => $port, default => $where,
                },
                'place' => $then['place'] ?? null, 'from' => $at->now + ($then['afterH'] ?? 0) * self::HOUR,
                'until' => isset($then['withinD']) ? $at->now + $then['withinD'] * self::DAY : null, 'missed' => $then['missed'] ?? null,
            ];
        }
        if (null !== $drawn) {
            $s->open = null;
        }
        $s->done[] = [$encounter, $choiceId, $index, $at->now, $port];
        if (0 < $hours = ($pays['hours'] ?? 0) * self::HOUR) {
            $s->seaAt = max($s->seaAt, $at->now) + $hours;
            $s->quayAt = max($s->quayAt, $at->now) + $hours;
        }

        return [
            'end' => $index, 'silverMinor' => ($end['gives']['silverMinor'] ?? 0) - ($pays['silverMinor'] ?? 0),
            'goods' => $goods, 'standing' => $this->standing($s) - $before,
        ];
    }

    /**
     * @param Choice       $choice
     * @param list<string> $officers
     */
    private function allowed(array $choice, StoryState $s, array $officers): bool
    {
        $needs = $choice['needs'] ?? [];
        if (isset($needs['officer']) && !\in_array($needs['officer'], $officers, true)) {
            return false;
        }

        return !isset($needs['knows'])
            || \in_array($needs['knows'], array_merge(...array_map(fn (array $done): array => $this->told($done)[1]['knows'] ?? [], $s->done)), true);
    }

    /** The sight a stopped ship has to herself here and has not looked at yet. A great port is seen from its quay. */
    public function sightHere(StoryState $s, Situation $at): ?string
    {
        if (null !== $at->docked && $this->log->isGreatPort($at->docked) && !isset($s->finds[$at->docked])) {
            return $at->docked;
        }
        $best = null;
        $nearest = $this->config['findM'];
        foreach ($this->places as $id => $place) {
            $away = min(hypot($place['pos']['x'] - $at->x, $place['pos']['z'] - $at->z), hypot($place['approach']['x'] - $at->x, $place['approach']['z'] - $at->z));
            if ($away <= $nearest && !isset($s->finds[$id])) {
                [$best, $nearest] = [$id, $away];
            }
        }

        return $best;
    }

    public function find(StoryState $s, Situation $at, string $id): void
    {
        if ($this->sightHere($s, $at) !== $id) {
            throw StoryRefusal::of('story_gone');
        }
        $s->finds[$id] = $at->now;
    }
}
