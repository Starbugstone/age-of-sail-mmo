<?php

declare(strict_types=1);

namespace App\Duel;

use App\Movement\Intent;
use App\Movement\Plan;
use App\Movement\Pose;
use App\Movement\Sailing;
use App\Movement\ShipContact;
use App\Movement\Wind;
use App\Shipyard\Refits;

/** One captain's private diversion of scheduled crews. The public routes keep sailing. */
final class Pursuit
{
    /** @param array{x:float,z:float} $origin */
    public function __construct(
        public string $role,
        public array $origin,
        public int $nextMs,
        public ?Duelist $escort = null,
        public string $tactic = 'pursue',
        public int $warningUntilMs = 0,
        public int $retreatMs = 0,
        public int $loadedMs = 0,
    ) {
    }

    /** @param array<string,mixed> $record */
    public static function restore(array $record): self
    {
        if (isset($record['escort'])) {
            $record['escort'] = Duelist::restore($record['escort']);
        }

        return new self(...$record);
    }

    /** @return array<string,mixed> */
    public function record(): array
    {
        return ['escort' => $this->escort?->record()] + get_object_vars($this);
    }

    public function clear(Rules $rules, Pose $player, Pose $enemy): bool
    {
        return hypot($player->x - $enemy->x, $player->z - $enemy->z) >= $rules->npc['escapeRangeM']
            || hypot($player->x - $this->origin['x'], $player->z - $this->origin['z']) >= $rules->npc['leashM'];
    }

    public function decide(Rules $rules, Duel $fight, int $at): void
    {
        $this->nextMs = $at + $rules->npc['decisionMs'];
        $enemy = $fight->defender;
        if (!$this->retreatMs && $enemy->hull <= $rules->npc['retreatHull']) {
            $this->retreatMs = $at;
        }
        $this->tactic = $this->steer($rules, $fight, $enemy, $fight->challenger, $at);
        if ('broadside' !== $this->tactic) {
            $this->warningUntilMs = 0;
        }
        if ($this->escort && !$this->escort->result) {
            if (!$rules->waters->allows($this->escort->plan->evaluate($at))) {
                $this->escort->result = 'sheltered';
            } else {
                $this->steer($rules, $fight, $this->escort, $enemy, $at);
            }
        }
    }

    private function steer(Rules $rules, Duel $fight, Duelist $ship, Duelist $target, int $at): string
    {
        $hostile = $ship === $fight->defender;
        $a = $ship->plan->evaluate($at);
        $b = $target->plan->evaluate($at);
        $range = hypot($b->x - $a->x, $b->z - $a->z);
        $bearing = atan2($b->x - $a->x, $b->z - $a->z);
        $heading = $bearing;
        $sails = 'full';
        $tactic = 'pursue';
        if ($this->retreatMs) {
            $tactic = 'retreat';
            $heading = $hostile ? $bearing + M_PI : $a->h;
            $sails = $hostile ? 'full' : 'furled';
        } elseif ($range < $rules->npc['clearanceM']) {
            $heading += M_PI;
        } elseif ($range <= $rules->npc['engageM']) {
            // Keep the near battery facing the target. Balance the estimated
            // bearing change during the turn against the gunner's limited lay.
            $aim = $rules->aim($ship, $target, $at);
            $side = $aim['side'];
            $lead = $target->plan->evaluate($this->nextMs);
            $heading = atan2($lead->x - $a->x, $lead->z - $a->z) + ('port' === $side ? M_PI_2 : -M_PI_2);
            $sails = 'furled';
            $tactic = $aim['ready'] ? 'broadside' : 'reload';
            if ($hostile && $aim['ready'] && !$this->warningUntilMs) {
                $this->warningUntilMs = max($fight->startMs, $at + $rules->npc['warningMs']);
            }
            if ($at >= $fight->startMs && (!$hostile || $at >= $this->warningUntilMs)
                && $aim['ready'] && $aim['bears']) {
                $fight->order($rules, $ship->plan->actorId, $ship->revision, 'fire', $side, $at);
                $tactic = 'reload';
                if ($hostile) {
                    $aim = $rules->aim($ship, $target, $at);
                }
            }
            if ($hostile) {
                $this->loadedMs = $at + $aim['reloadMs'];
            }
        }

        // All crews share the captain's current local wind. The same planner
        // handles hull limits, turning, sail response, oars and coast clipping.
        $weather = $fight->challenger->plan->wind;
        $wind = new Wind($weather['rev'], $weather['fromDeg'], $weather['kn'], $weather['sea'], $fight->endMs);
        $hull = $rules->data->hull($ship->hullId, $ship->refits) ?? throw new \LogicException('Unknown scheduled hull.');
        $turn = new Intent(0, rad2deg(Sailing::wrap($heading)), $sails, !$this->retreatMs || $hostile);
        $path = $rules->data->planner()->plan($at, $a, $turn, $hull, $rules->npc['loadPermille'] / 1000, $wind, min($at + 10000, $fight->endMs));
        foreach ([$fight->challenger, $fight->defender, $this->escort] as $other) {
            if ($other && $other !== $ship && !$other->result && $other->plan->endMs > $at) {
                $obstacle = $rules->data->hull($other->hullId) ?? throw new \LogicException('Unknown combat hull.');
                $path = ShipContact::clip($path, $hull, $obstacle, $other->plan, min($this->nextMs, $other->plan->endMs));
            }
        }
        $ship->plan = Plan::fromPath($path, $ship->plan->actorId, $ship->plan->sceneId, 1, $ship->plan->rev + 1, $wind, $turn);

        return $tactic;
    }

    /** @return array<string,mixed> */
    public function snapshot(Rules $rules, Duelist $enemy, int $at): array
    {
        $report = [
            'role' => $this->role, 'tactic' => $this->tactic, 'origin' => $this->origin,
            'escapeRangeM' => $rules->npc['escapeRangeM'], 'leashM' => $rules->npc['leashM'],
            'hullId' => $enemy->hullId, 'gunPairs' => Refits::gunPairs($enemy->refits), 'plan' => $enemy->plan->toArray(false),
            'reloadMs' => max(0, $this->loadedMs - $at),
            'warningMs' => $this->warningUntilMs ? max(0, $this->warningUntilMs - $at) : -1,
        ];
        $escort = $this->escort;
        if ($escort) {
            $report['escort'] = [
                'id' => $escort->plan->actorId, 'name' => $escort->name, 'hullId' => $escort->hullId,
                'gunPairs' => Refits::gunPairs($escort->refits), 'plan' => $escort->plan->toArray(false),
                'sails' => $escort->plan->intent->sails, 'rowing' => $escort->plan->intent->rowing,
            ];
            if ($escort->result) {
                $report['escort']['withdrawn'] = true;
            }
        }

        return $report;
    }
}
