<?php

declare(strict_types=1);

namespace App\Calling;

use App\World\SharedData;

/**
 * Commissions and callings (docs/commissions.md): when a leg is done, what finishing pays and which
 * traits a captain may carry. Mirrors frontend/apps/ocean-lab/src/atlas/calling/callingRules.ts;
 * both pin shared/data/captain/callings/parity.json. The papers on a board are drawn by Boards.
 *
 * @phpstan-import-type Offer from TaskState
 * @phpstan-import-type Task from TaskState
 *
 * @phpstan-type End array{to:'home'|'there'|'near',name:string,stake:string,pay:int,friend?:string,crosses?:string,calling?:string,done:string}
 * @phpstan-type Work array{id:string,calling:string,patron:string,there:'port'|'sight',legs:list<string>,ends:array{End,End}}
 * @phpstan-type Calling array{id:string,titles:list<string>,traits:list<array{string,string}>}
 * @phpstan-type Span array{id:string,km:array{int,int},rank:int,legs:int,xp:int,units:array<string,int>}
 * @phpstan-type Rates array{baseMinor:int,perKmMinor:int,capMinor:int,regardPercent:int}
 */
final class CallingRules
{
    /** @var array<string,Work> */
    public readonly array $works;
    /** @var list<Calling> */
    public readonly array $callings;
    /** @var array<string,Span> */
    public readonly array $spans;
    /** @var Rates */
    public readonly array $rates;
    public readonly int $boardRank;
    public readonly int $windowTicks;
    public readonly int $carried;
    /** @var list<int> */
    private readonly array $levels;

    public function __construct(string $sharedDataDir)
    {
        $dir = $sharedDataDir.'/captain/callings';
        /** @var array{works:list<Work>} $works */
        $works = SharedData::json($dir.'/works.json');
        /** @var array{carried:int,levels:list<int>,callings:list<Calling>} $callings */
        $callings = SharedData::json($dir.'/callings.json');
        /** @var array{boardRank:int,windowTicks:int,spans:list<Span>,pay:Rates} $rules */
        $rules = SharedData::json($dir.'/rules.json');
        $this->works = array_column($works['works'], null, 'id');
        $this->callings = $callings['callings'];
        $this->levels = $callings['levels'];
        $this->carried = $callings['carried'];
        $this->spans = array_column($rules['spans'], null, 'id');
        $this->rates = $rules['pay'];
        $this->boardRank = $rules['boardRank'];
        $this->windowTicks = $rules['windowTicks'];
    }

    /**
     * How much of it a leg asks for.
     *
     * @param Offer|Task $offer
     */
    public function needed(array $offer, string $leg): int
    {
        return $this->spans[$offer['span']]['units'][$leg] ?? 1;
    }

    /** @param Offer $offer */
    public static function start(TaskState $state, array $offer): TaskState
    {
        return $state->next([...$offer, 'leg' => 0, 'count' => 0, 'crews' => [], 'end' => null]);
    }

    /**
     * All legs done: what is left is the decision, then the last port.
     *
     * @param Task $task
     */
    public function turning(array $task): bool
    {
        return $task['leg'] >= \count($this->works[$task['work']]['legs']);
    }

    /**
     * What a verified deed moves in the commission in hand. The same state when it moves nothing.
     *
     * @param array{type:string,id?:string,good?:string,units?:int,ship?:int,...} $deed
     */
    public function advance(TaskState $state, array $deed, ?string $port): TaskState
    {
        $task = $state->now;
        if (null === $task || !isset($this->works[$task['work']]) || $this->turning($task)) {
            return $state;
        }
        $leg = $this->works[$task['work']]['legs'][$task['leg']];
        $id = $deed['id'] ?? '';
        $type = $deed['type'];
        $crews = $task['crews'];
        $more = match ($leg) {
            'sell' => 'sale' === $type && ($deed['good'] ?? null) === $task['good'] && $port === $task['there'] ? $deed['units'] ?? 0 : 0,
            'catch' => 'catch' === $type ? $deed['units'] ?? 0 : 0,
            'hail' => 'hail' === $type && !\in_array($deed['ship'] ?? 0, $crews, true) ? 1 : 0,
            'call' => (int) ('port' === $type && $id === $task['there']),
            'near' => (int) ('port' === $type && $id === $task['near']),
            'sight' => (int) (\in_array($type, ['place', 'landmark'], true) && $id === $task['there']),
            default => throw new \LogicException('Unknown leg '.$leg.'.'),
        };
        if (0 === $more) {
            return $state;
        }
        $count = $task['count'] + $more;
        if ($count >= $this->needed($task, $leg)) {
            return $state->next([...$task, 'leg' => $task['leg'] + 1, 'count' => 0, 'crews' => []]);
        }

        return $state->next([...$task, 'count' => $count, 'crews' => 'hail' === $leg ? [...$crews, $deed['ship'] ?? 0] : $crews]);
    }

    /**
     * The port where this end is handed over.
     *
     * @param Offer|Task $offer
     */
    public function portOf(array $offer, int $end): string
    {
        return $offer[$this->works[$offer['work']]['ends'][$end]['to']] ?? throw new \LogicException('No port for that end.');
    }

    /**
     * What this end pays, in soldi, to a captain its patron knows.
     *
     * @param Offer|Task $offer
     */
    public function pay(array $offer, int $end, CallingRecord $record): int
    {
        $work = $this->works[$offer['work']];
        $full = $this->rates['baseMinor'] + $this->rates['perKmMinor'] * $this->lengthKm($offer, $end);
        $asked = intdiv($full * $work['ends'][$end]['pay'], 100);
        $paid = intdiv($asked * (100 + $this->rates['regardPercent'] * ($record->regard[$work['patron']] ?? 0)), 100);

        return 10 * intdiv(min($paid, $this->rates['capMinor']), 10);
    }

    /**
     * Kilometres of the whole commission. The three places lie on one line: home, there, near.
     *
     * @param Offer|Task $offer
     */
    private function lengthKm(array $offer, int $end): int
    {
        $work = $this->works[$offer['work']];
        $at = ['home' => 0, 'there' => $offer['km'], 'near' => $offer['km'] + $offer['nearKm']];
        $here = $sum = 0;
        foreach ([...array_diff($work['legs'], ['catch', 'hail']), $work['ends'][$end]['to']] as $stop) {
            $next = $at[$stop] ?? $at['there'];
            $sum += abs($next - $here);
            $here = $next;
        }

        return $sum;
    }

    /**
     * The record after this commission is handed over.
     *
     * @param Task $task
     */
    public function finished(CallingRecord $record, array $task, int $end, int $utcMs): CallingRecord
    {
        $work = $this->works[$task['work']];
        $chosen = $work['ends'][$end];
        $calling = $chosen['calling'] ?? $work['calling'];
        $xp = [...$record->xp, $calling => ($record->xp[$calling] ?? 0) + $this->spans[$task['span']]['xp']];
        $taken = array_filter($record->taken, static fn (int $until): bool => $until > $utcMs);
        if ($task['until'] > $utcMs) {
            $taken[$task['key']] = $task['until'];
        }

        return new CallingRecord(
            $record->rev + 1,
            $xp,
            $record->traits,
            [...$record->regard, ...(isset($chosen['crosses']) ? [$chosen['crosses'] => -1] : []), ...(isset($chosen['friend']) ? [$chosen['friend'] => 1] : [])],
            $taken,
            $this->badge($xp),
        );
    }

    /** @param array<string,int> $xp */
    private function level(array $xp, string $calling): int
    {
        return \count(array_filter($this->levels, static fn (int $need): bool => ($xp[$calling] ?? 0) >= $need));
    }

    /** @param array<string,int> $xp */
    private function badge(array $xp): string
    {
        $best = 0;
        foreach ($this->callings as $i => $calling) {
            if (($xp[$calling['id']] ?? 0) > ($xp[$this->callings[$best]['id']] ?? 0)) {
                $best = $i;
            }
        }
        $level = $this->level($xp, $this->callings[$best]['id']);

        return $level > 0 ? ($best + 1).'.'.$level : '';
    }

    /**
     * Whether a captain may carry just these: one of each pair the levels have opened.
     *
     * @param list<string> $traits
     */
    public function mayCarry(CallingRecord $record, array $traits): bool
    {
        $open = [];
        foreach ($this->callings as $calling) {
            foreach (\array_slice($calling['traits'], 0, $this->level($record->xp, $calling['id'])) as $pair) {
                $open += array_fill_keys($pair, $pair[0]);
            }
        }
        $pairs = array_map(static fn (string $id): ?string => $open[$id] ?? null, $traits);

        return \count($traits) <= $this->carried && !\in_array(null, $pairs, true) && \count(array_unique($pairs)) === \count($pairs);
    }

    /** @param list<string> $traits */
    public static function carry(CallingRecord $record, array $traits): CallingRecord
    {
        return new CallingRecord($record->rev + 1, $record->xp, $traits, $record->regard, $record->taken, $record->badge);
    }
}
