<?php

declare(strict_types=1);

namespace App\Kraken;

use App\Movement\Json;
use App\Movement\Plan;
use App\Shipyard\Guns;

/**
 * @phpstan-import-type Window from Schedule
 *
 * @phpstan-type Event array{seq:int,atMs:int,kind:string,actorId:int,value:int}
 */
final class Encounter
{
    /** @var array<int,Participant> */
    public array $ships = [];

    /** @var list<Event> */
    public array $events = [];

    /** @param Window $area */
    public function __construct(
        public readonly array $area,
        public readonly int $startMs,
        public readonly int $endMs,
        public int $strength,
        public Attack $pass,
        public int $wave = 1,
        public int $cursor = 0,
        public int $lastEventMs = 0,
        public int $lastHitMs = 0,
        public string $result = '',
        public int $resolvedMs = 0,
        public int $shareMinor = 0,
        public int $mostGunners = 1,
        public int $damageCarry = 0,
        public int $attempt = 1,
    ) {
    }

    /** @param Window $area
     * @param list<Plan> $fleet
     */
    public static function open(Schedule $rules, array $area, Plan $first, int $now, array $fleet = []): self
    {
        $strength = $rules->fight['strength'];
        $pass = Attack::breach($rules, $area, 1, $first->evaluate($now), $now, $strength, [$first, ...$fleet]);

        return new self($area, $now, min($now + $rules->rules['maxFightMs'], $area['endsMs']), $strength, $pass);
    }

    public static function restore(string $json): self
    {
        $state = Json::decode($json);
        $state['pass'] = new Attack(...Json::arr($state['pass']));

        return new self(...$state);
    }

    public function record(): string
    {
        $state = get_object_vars($this);
        unset($state['ships'], $state['events']);

        return json_encode($state, JSON_THROW_ON_ERROR);
    }

    private function event(int $now, string $kind, int $actor = 0, int $value = 0): void
    {
        $this->lastEventMs = $now;
        $this->events[] = ['seq' => ++$this->cursor, 'atMs' => $now, 'kind' => $kind, 'actorId' => $actor, 'value' => $value];
    }

    /** @return array<int,Participant> */
    private function afloat(): array
    {
        return array_filter($this->ships, static fn (Participant $s): bool => 'fighting' === $s->status);
    }

    public function seats(): int
    {
        return count(array_filter($this->ships, static fn (Participant $s): bool => 'withdrawn' !== $s->status));
    }

    public function full(): bool
    {
        return $this->seats() >= $this->area['maxParticipants'] || count($this->ships) >= 4 * $this->area['maxParticipants'];
    }

    public function join(Schedule $rules, Plan $plan, int $leaseMs, int $refits, int $now): bool
    {
        if (isset($this->ships[$plan->actorId]) || $this->full() || $this->result || $now < $this->startMs || $now >= $this->endMs
            || $leaseMs <= $now || Participant::gap($this->area, $plan->evaluate($now)) <= 0) {
            return false;
        }
        $ship = $rules->fight['ship'];
        $member = new Participant($plan, $leaseMs, $refits, $ship['hull'], $ship['repairs']);
        $member->track($plan, $leaseMs, $this->area, $now);
        if ($now >= $this->pass->warnMs) {
            $member->protectedWave = $this->wave;
        }
        $this->ships[$plan->actorId] = $member;
        ksort($this->ships);
        $this->event($now, 'join', $plan->actorId);

        return true;
    }

    public static function split(int $coins, int $eligible): int
    {
        return $eligible ? 100 * intdiv($coins + $eligible - 1, $eligible) : 0;
    }

    private function finish(string $result, int $at): void
    {
        $this->result = $result;
        $this->resolvedMs = $at;
        $seats = $this->seats();
        $pool = $this->area['rewardSilver'] + max(0, $seats - 1) * $this->area['rewardPerExtraSilver'];
        $this->shareMinor = 'victory' === $result ? self::split($pool, $seats) : 0;
        $this->event($at, $result, 0, $this->shareMinor);
        foreach ($this->ships as $ship) {
            $ship->gripMs = 0;
            $ship->closingSeq = $this->cursor;
        }
    }

    public function prize(Participant $ship): int
    {
        return 'withdrawn' === $ship->status ? 0 : $this->shareMinor;
    }

    public function nextEvent(): int
    {
        $next = $this->endMs;
        foreach ($this->ships as $s) {
            if ('fighting' === $s->status) {
                $next = min($next, $this->pass->resolved ? $this->pass->nextMs : $this->pass->impactMs,
                    $s->leaseMs, $s->exitMs ?? PHP_INT_MAX, $s->repairMs ?: PHP_INT_MAX);
            }
            if ('withdrawn' !== $s->status) {
                $next = min($next, $s->incoming[0]['dueMs'] ?? PHP_INT_MAX);
            }
        }

        return $next;
    }

    // Keep progress on a constant health bar. Each extra firing ship increases
    // resistance to future hits only. Carry fractions so light guns always count.
    private function damage(Schedule $rules, int $raw): int
    {
        $base = $rules->fight['strength'];
        $effective = $base + ($this->mostGunners - 1) * $rules->rules['strengthPerExtra'];
        $units = $this->damageCarry + intdiv($raw * $base * 1000000 + $effective - 1, $effective);
        $this->damageCarry = $units % 1000000;

        return intdiv($units, 1000000);
    }

    public function advance(Schedule $rules, int $now): void
    {
        while (!$this->result && ($at = $this->nextEvent()) <= $now) {
            if ($at >= $this->endMs) {
                $this->finish('expired', $at);

                return;
            }
            // A gun already fired can still win the fight after its ship sinks.
            foreach ($this->ships as $id => $ship) {
                if ('withdrawn' === $ship->status) {
                    continue;
                }
                while (($ship->incoming[0]['dueMs'] ?? null) === $at) {
                    $round = array_shift($ship->incoming);
                    ++$ship->hits;
                    $this->lastHitMs = $at;
                    $loss = $this->damage($rules, $round['damage']);
                    $this->strength = max(0, $this->strength - $loss);
                    $this->event($at, 'hit', $id, $loss);
                    if (!$this->strength) {
                        $this->finish('victory', $at);

                        return;
                    }
                    if ('grab' === $this->pass->kind && !$this->pass->brokenMs && $at >= $this->pass->warnMs && $at < $this->pass->impactMs + 1000 * $rules->fight['gripSec']) {
                        $this->pass->brokenMs = $at;
                        foreach ($this->afloat() as $held) {
                            $held->gripMs = 0;
                        }
                        $this->event($at, 'break', $id);
                    }
                }
            }
            foreach ($this->afloat() as $id => $ship) {
                if ($at === $ship->exitMs || $at === $ship->leaseMs) {
                    $ship->status = 'withdrawn';
                    $this->event($at, $at === $ship->exitMs ? 'escaped' : 'absent', $id);
                } elseif ($at === $ship->repairMs) {
                    $ship->repairMs = 0;
                    --$ship->kits;
                    $ship->hull = min($rules->fight['ship']['hull'], $ship->hull + $rules->fight['ship']['patch']);
                    $this->event($at, 'patched', $id, $ship->hull);
                }
            }
            if ($at === $this->pass->impactMs) {
                $this->strike($rules, $at);
            }
            $alive = array_values($this->afloat());
            if (!$alive) {
                foreach ($this->ships as $ship) {
                    if ('sunk' === $ship->status && $ship->incoming) {
                        continue 2;
                    }
                }
                $this->finish($this->seats() ? 'defeat' : 'abandoned', $at);

                return;
            }
            if ($at === $this->pass->nextMs) {
                $target = $alive[$this->wave % count($alive)];
                ++$this->wave;
                $plans = array_map(static fn (Participant $s): Plan => $s->plan, $alive);
                $this->pass = Attack::breach($rules, $this->area, $this->wave, $target->plan->evaluate($at), $at, $this->strength, $plans);
                foreach ($alive as $s) {
                    ++$s->revision;
                    $s->checkCourse = true;
                }
                $this->event($at, 'breach', $target->plan->actorId, $this->wave);
            }
        }
    }

    private function strike(Schedule $rules, int $at): void
    {
        $pass = $this->pass;
        $pass->resolved = true;
        $this->event($at, $pass->kind);
        if ($pass->brokenMs) {
            return;
        }
        foreach ($this->afloat() as $id => $ship) {
            if ($ship->protectedWave === $this->wave || !$pass->threatened($ship->plan->evaluate($at))) {
                continue;
            }
            $braced = $at < $ship->braceUntilMs;
            $ship->lastLoss = min($ship->hull, $braced ? intdiv($pass->damage + 3, 4) : $pass->damage);
            $ship->lastBlowMs = $at;
            $ship->hull -= $ship->lastLoss;
            $ship->repairMs = 0;
            $this->event($at, $braced ? 'braced' : 'damage', $id, $ship->lastLoss);
            if (!$ship->hull) {
                $ship->status = 'sunk';
                $this->event($at, 'sunk', $id);
            } elseif ('grab' === $pass->kind && !$braced) {
                $ship->grab($at, $at + 1000 * $rules->fight['gripSec']);
            }
        }
    }

    /** @return array{canBrace:bool,canRepair:bool,canFire:bool,aim:array{side:string,bearing:float,error:float,rangeM:float,bears:bool,exposed:bool,reloadMs:int,rounds:list<array{station:int,damage:int,dueMs:int}>}} */
    private function options(Schedule $rules, Guns $guns, Participant $ship, int $now, int $pairs): array
    {
        $pass = $this->pass;
        $available = !$this->result && 'fighting' === $ship->status && !$ship->busy($now);
        $aim = $ship->aim($rules, $guns, $pass, $now, $ship->reserve + $pairs * $rules->rules['roundsPerPair']);

        return [
            'canBrace' => $available && !$pass->brokenMs && $now >= $pass->warnMs && $now < $pass->impactMs && $now >= $ship->braceReadyMs && $ship->protectedWave !== $this->wave,
            'canRepair' => $available && $ship->kits > 0 && $now >= $ship->gripMs && $ship->hull < $rules->fight['ship']['hull'],
            'canFire' => $available && $aim['exposed'] && $aim['bears'] && [] !== $aim['rounds'] && $aim['rounds'][count($aim['rounds']) - 1]['dueMs'] < $this->endMs,
            'aim' => $aim,
        ];
    }

    public function order(Schedule $rules, Guns $guns, int $id, int $revision, string $order, int $now, int $pairs): int|string
    {
        $ship = $this->ships[$id] ?? null;
        if (!$ship || 'fighting' !== $ship->status || $this->result || $now >= $this->endMs) {
            return 'encounter_closed';
        }
        if ($ship->revision !== $revision) {
            return 'encounter_stale';
        }
        $options = $this->options($rules, $guns, $ship, $now, $pairs);
        $opened = 0;
        if ('brace' === $order && $options['canBrace']) {
            $ship->braceUntilMs = $now + 1000 * $rules->fight['ship']['braceSec'];
            $ship->braceReadyMs = $now + 1000 * $rules->fight['ship']['braceRecoverySec'];
        } elseif ('repair' === $order && $options['canRepair']) {
            $ship->repairMs = $now + 1000 * $rules->fight['ship']['repairSec'];
        } elseif ('fire' === $order && $options['canFire']) {
            $opened = $ship->discharge($rules, $guns, $options['aim'], $now);
            $gunners = count(array_filter($this->afloat(), static fn (Participant $s): bool => $s->fired > 0));
            $this->mostGunners = max($this->mostGunners, $gunners);
        } else {
            return 'order_unavailable';
        }
        ++$ship->revision;
        $this->event($now, $order, $id, count($ship->incoming));

        return $opened;
    }

    /** @return array<string,mixed> */
    public function snapshot(Schedule $rules, Guns $guns, int $id, int $now, int $pairs): array
    {
        $ship = $this->ships[$id];
        $options = $this->options($rules, $guns, $ship, $now, $pairs);
        $aim = $options['aim'];
        $roster = [];
        foreach ($this->ships as $actorId => $other) {
            if ('withdrawn' !== $other->status) {
                $roster[] = ['actorId' => $actorId, 'hull' => $other->hull, 'hits' => $other->hits, 'status' => $other->status];
            }
        }

        return [
            'id' => $this->area['startsMs'], 'cursor' => $this->cursor, 'revision' => $ship->revision,
            'startMs' => $this->startMs, 'endMs' => $this->endMs, 'resolvedMs' => $this->resolvedMs,
            'wave' => $this->wave, 'pass' => get_object_vars($this->pass), 'strength' => $this->strength,
            'lastHitMs' => $this->lastHitMs, 'ships' => $roster, 'result' => $this->result, 'shareMinor' => $this->prize($ship),
            'status' => $ship->status, 'hull' => $ship->hull, 'kits' => $ship->kits, 'braceUntilMs' => $ship->braceUntilMs,
            'repairMs' => $ship->repairMs, 'gripMs' => $ship->gripMs, 'lastBlowMs' => $ship->lastBlowMs, 'lastLoss' => $ship->lastLoss,
            'hits' => $ship->hits, 'fired' => $ship->fired, 'reserve' => $ship->reserve, 'pairs' => $pairs,
            'roundsPerPair' => $rules->rules['roundsPerPair'], 'protected' => $ship->protectedWave === $this->wave,
            'side' => $aim['side'], 'reloadMs' => $aim['reloadMs'], 'ready' => count($aim['rounds']),
            'canFire' => $options['canFire'], 'canBrace' => $options['canBrace'], 'canRepair' => $options['canRepair'],
        ];
    }
}
