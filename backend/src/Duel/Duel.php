<?php

declare(strict_types=1);

namespace App\Duel;

use App\Movement\Json;
use App\Movement\MovementException;
use App\Movement\Pose;

/**
 * The owner's practice fight. A second player must accept. A scheduled crew
 * enters only after a deliberate faction order.
 *
 * @phpstan-import-type Round from Rules
 *
 * @phpstan-type Point array{x: float,z: float,h: float,v: float}
 * @phpstan-type Volley array{seq:int,actorId:int,side:string,atMs:int,from:Point,target:Point,rounds:list<Round>}
 */
final class Duel
{
    /** @param list<Volley> $volleys
     * @param list<array{int,int,int}> $pending due ms, shooter id, practice damage
     */
    public function __construct(
        public Duelist $challenger,
        public Duelist $defender,
        public int $invitedMs,
        public int $expiresMs,
        public int $throughMs,
        public int $id = 0,
        public int $cursor = 1,
        public int $startMs = 0,
        public int $endMs = 0,
        public int $resolvedMs = 0,
        public int $seq = 0,
        public array $volleys = [],
        public array $pending = [],
        public ?Pursuit $npc = null,
    ) {
    }

    public static function restore(int $id, string $json): self
    {
        $state = Json::decode($json);
        unset($state['origins']);
        $state['challenger'] = Duelist::restore($state['challenger']);
        $state['defender'] = Duelist::restore($state['defender']);
        if (isset($state['npc'])) {
            $state['npc'] = Pursuit::restore($state['npc']);
        }

        $state['id'] = $id;

        return new self(...$state);
    }

    public function record(): string
    {
        $state = get_object_vars($this);
        unset($state['id']);
        $state['challenger'] = $this->challenger->record();
        $state['defender'] = $this->defender->record();
        if ($this->npc) {
            $state['npc'] = $this->npc->record();
        } else {
            unset($state['npc']);
        }

        return json_encode($state, JSON_THROW_ON_ERROR | JSON_PRESERVE_ZERO_FRACTION);
    }

    public function member(int $actor): Duelist
    {
        return match ($actor) {
            $this->challenger->plan->actorId => $this->challenger,
            $this->defender->plan->actorId => $this->defender,
            $this->npc?->escort?->plan->actorId => $this->npc->escort,
            default => throw MovementException::of('duel_closed'),
        };
    }

    private function opponent(Duelist $ship): Duelist
    {
        return $ship === $this->defender ? $this->challenger : $this->defender;
    }

    public function accepted(): bool
    {
        return $this->startMs > 0 && !$this->resolvedMs;
    }

    /** @return array<int,array{plan:\App\Movement\Plan,hullId:string}> keyed by the public negative actor ID */
    public function diversions(): array
    {
        if (!$this->npc || !$this->accepted()) {
            return [];
        }
        $ships = [];
        foreach ([$this->defender, $this->npc->escort] as $ship) {
            if ($ship && !$ship->result) {
                $ships[$ship->plan->actorId] = ['plan' => $ship->plan, 'hullId' => $ship->hullId];
            }
        }

        return $ships;
    }

    private function phase(int $now): string
    {
        return match (true) {
            $this->resolvedMs > 0 => 'finished',
            !$this->startMs => 'invited',
            $now < $this->startMs => 'countdown',
            default => 'fighting',
        };
    }

    public function finish(int $at, string $result, ?string $other = null): void
    {
        if (!$this->resolvedMs) {
            $this->throughMs = $at;
            $this->resolvedMs = $at;
            // Keep the volley history for display. No later impact can resolve.
            $this->pending = [];
            $this->challenger->result = $result;
            $this->defender->result = $other ?? $result;
            ++$this->cursor;
        }
    }

    /**
     * Advance the old plans before a helm change. Sample the safety boundary at most
     * one second apart, as well as at every shot, impact and lease or time limit.
     * The pending queue is separate from the four display volleys. Each gun takes
     * at least 22 s to reload, much longer than a full ripple and flight (< 6 s).
     */
    public function advance(Rules $rules, int $now): void
    {
        if ($this->resolvedMs || $now < $this->throughMs) {
            return;
        }
        // Take decisions at fixed instants even after a delayed poll. Complete
        // all earlier impacts and safety crossings before each new broadside.
        $npc = $this->npc;
        while ($npc && $npc->nextMs <= $now) {
            $this->advanceTo($rules, $npc->nextMs);
            if ($this->resolvedMs) {
                return;
            }
            $npc->decide($rules, $this, $this->throughMs);
            ++$this->cursor;
        }
        $this->advanceTo($rules, $now);
    }

    private function cutoff(Rules $rules): int
    {
        return $this->npc?->retreatMs ? min($this->endMs, $this->npc->retreatMs + $rules->npc['retreatMs']) : $this->endMs;
    }

    private function advanceTo(Rules $rules, int $now): void
    {
        $a = $this->challenger;
        $b = $this->defender;
        $until = $this->npc ? $a->leaseMs : min($a->leaseMs, $b->leaseMs);
        $end = $this->cutoff($rules) ?: $this->expiresMs;
        $through = min($now, $until, $end, $a->shelterMs ?: PHP_INT_MAX, $b->shelterMs ?: PHP_INT_MAX);
        $times = [$through => []];
        $moving = max($a->plan->endMs, $b->plan->endMs);
        for ($t = $this->throughMs + $rules->duel['pollMs']; $t < $through && $t <= $moving; $t += $rules->duel['pollMs']) {
            $times[$t] = [];
        }
        $lastRound = 0;
        $pending = [];
        foreach ($this->pending as [$due, $actor, $damage]) {
            $lastRound = max($lastRound, $due);
            if ($due > $through) {
                $pending[] = [$due, $actor, $damage];
            } else {
                $times[$due][] = [$actor, $damage];
            }
        }
        $this->pending = $pending;

        ksort($times);
        foreach ($times as $at => $rounds) {
            $pa = $a->plan->evaluate($at);
            $pb = $b->plan->evaluate($at);
            $escaped = $this->npc && $this->npc->clear($rules, $pa, $pb);
            if ($escaped) {
                // Narrow this last interval to a millisecond. An escape just
                // before impact or lease expiry must survive a delayed poll.
                $from = $this->throughMs;
                while ($from + 1 < $at) {
                    $mid = intdiv($from + $at, 2);
                    if ($this->npc->clear($rules, $a->plan->evaluate($mid), $b->plan->evaluate($mid))) {
                        $at = $mid;
                    } else {
                        $from = $mid;
                    }
                }
                $pa = $a->plan->evaluate($at);
                $pb = $b->plan->evaluate($at);
            }
            $this->throughMs = $at;
            if ($at >= $until) {
                $this->finish($at, 'disconnected');
            } elseif ($at >= $end && !$this->npc) {
                $this->finish($at, $this->startMs ? 'draw' : 'expired');
            } elseif (($at === $through || $rounds || $this->npc) && ((0 !== $a->shelterMs && !$rules->waters->allows($pa))
                || (0 !== $b->shelterMs && !$rules->waters->allows($pb)))) {
                $this->finish($at, 'sheltered');
            } elseif ($at >= $end) {
                $this->finish($at, $this->npc?->retreatMs ? 'victory' : 'draw');
            } elseif ($escaped) {
                $this->finish($at, $this->npc->retreatMs ? 'victory' : 'escaped');
            } elseif (!$this->npc && $this->startMs && hypot($pa->x - $pb->x, $pa->z - $pb->z) >= $rules->duel['escapeRangeM']) {
                $away = self::outward($pa, $pb, $a, $at) >= self::outward($pb, $pa, $b, $at);
                $this->finish($at, $away ? 'escaped' : 'withdrew', $away ? 'withdrew' : 'escaped');
            }
            if ($this->resolvedMs) {
                return;
            }

            // Resolve all contacts at one instant together, independent of which
            // captain polled first. A later turn cannot rewind an accepted volley.
            foreach ($rounds as [$actor, $damage]) {
                if ($damage) {
                    $gunner = $this->member($actor);
                    $target = $this->opponent($gunner);
                    $target->hull = max(0, $target->hull - $damage);
                    ++$gunner->hits;
                }
                ++$this->cursor;
            }
            if (!$a->hull || !$b->hull) {
                if ($a->hull === $b->hull) {
                    $this->finish($at, 'draw');
                } else {
                    $this->finish($at, $a->hull ? 'victory' : 'defeat', $a->hull ? 'defeat' : 'victory');
                }

                return;
            }
            if (!$this->npc && $at === $lastRound && !$a->pairs && !$b->pairs && !$a->reserve && !$b->reserve) {
                $this->finish($at, 'draw');

                return;
            }
        }
    }

    /** Compare recent outward speeds, so earlier travel in company grants no escape credit. */
    private static function outward(Pose $p, Pose $q, Duelist $ship, int $at): float
    {
        $dt = min(1000, $at - $ship->plan->t0);
        $prior = $ship->plan->evaluate($at - $dt);
        $vx = $dt > 0 ? 1000 * ($p->x - $prior->x) / $dt : $p->v * sin($p->h);
        $vz = $dt > 0 ? 1000 * ($p->z - $prior->z) / $dt : $p->v * cos($p->h);

        return ($p->x - $q->x) * $vx + ($p->z - $q->z) * $vz;
    }

    /** Return the number of new powder and shot pairs to open, or a refusal code. */
    public function order(Rules $rules, int $actor, int $revision, string $order, string $side, int $now): int|string
    {
        $ship = $this->member($actor);
        $other = $this->opponent($ship);
        if ($this->resolvedMs) {
            return 'duel_closed';
        }
        if ($revision !== $ship->revision) {
            return 'duel_stale';
        }
        $opened = 0;
        if ('fire' === $order) {
            if ('fighting' !== $this->phase($now)) {
                return 'duel_wait';
            }
            $aim = $rules->aim($ship, $other, $now);
            if ($side !== $aim['side'] || abs($aim['errorDeg']) > $rules->duel['fireArcDeg']) {
                return 'duel_angle';
            }
            if ($aim['reloadMs'] < 0) {
                return 'duel_range';
            }
            if (!$ship->reserve && !$ship->pairs) {
                return 'duel_ammo';
            }
            if (!$aim['ready']) {
                return 'duel_reload';
            }
            $opened = (int) ($ship->reserve < $aim['ready']);
            $ship->pairs -= $opened;
            $ship->reserve += $opened * $rules->duel['roundsPerPair'] - $aim['ready'];
            $ship->fired += $aim['ready'];
            $guns = $rules->guns->battery($ship->hullId, $ship->refits);
            foreach ($aim['rounds'] as $round) {
                $this->pending[] = [$round['dueMs'], $actor, $round['damage']];
                $n = $round['station'];
                $ship->reload[$side.$n] = $now + 1000 * $guns[$n]['reloadSec'];
            }
            $this->volleys[] = ['seq' => ++$this->seq, 'actorId' => $actor, 'side' => $side, 'atMs' => $now,
                'from' => $ship->plan->evaluate($now)->toArray(), 'target' => $other->plan->evaluate($now)->toArray(), 'rounds' => $aim['rounds']];
            $this->volleys = array_slice($this->volleys, -4);
        } else {
            if ($this->startMs || ('cancel' === $order) !== ($ship === $this->challenger)) {
                return 'duel_stale';
            }
            if ('accept' === $order) {
                $a = $ship->plan->evaluate($now);
                $b = $other->plan->evaluate($now);
                if (hypot($a->x - $b->x, $a->z - $b->z) > $rules->duel['inviteRangeM']) {
                    return 'duel_distance';
                }
                $this->startMs = $now + $rules->duel['countdownMs'];
                $this->endMs = $this->startMs + $rules->duel['fightMs'];
            } else {
                $this->finish($now, 'cancel' === $order ? 'cancelled' : 'declined');
            }
        }
        ++$ship->revision;
        ++$this->cursor;

        return $opened;
    }

    /** @return array<string,mixed> */
    public function snapshot(Rules $rules, int $actor, int $now): array
    {
        $ship = $this->member($actor);
        $other = $this->opponent($ship);
        $phase = $this->phase($now);
        $aim = $rules->aim($ship, $other, $this->resolvedMs ?: $now);
        unset($aim['rounds']);

        return [
            'id' => $this->id, 'cursor' => $this->cursor, 'revision' => $ship->revision, 'phase' => $phase,
            'outgoing' => $ship === $this->challenger, 'opponentId' => $other->plan->actorId, 'opponentName' => $other->name,
            'opponentSails' => $other->plan->intent->sails, 'opponentRowing' => $other->plan->intent->rowing,
            'invitedMs' => $this->invitedMs, 'expiresMs' => $this->expiresMs, 'startMs' => $this->startMs,
            'endMs' => $this->cutoff($rules), 'resolvedMs' => $this->resolvedMs, 'result' => $ship->result,
            'hull' => $ship->hull, 'opponentHull' => $other->hull, 'fired' => $ship->fired, 'hits' => $ship->hits,
            'reserve' => $ship->reserve, 'pairs' => $ship->pairs, 'volleys' => $this->volleys,
            'canFire' => 'fighting' === $phase && $aim['ready'] > 0 && abs($aim['errorDeg']) <= $rules->duel['fireArcDeg'],
        ] + $aim + ($this->npc ? ['npc' => $this->npc->snapshot($rules, $this->defender, $this->resolvedMs ?: $now)] : []);
    }
}
