<?php

declare(strict_types=1);

namespace App\Duel;

use App\Captain\CaptainState;
use App\Faction\TollRules;
use App\Market\MarketRefusal;
use App\Movement\Intent;
use App\Movement\Leg;
use App\Movement\MovementStore;
use App\Movement\Plan;
use App\Movement\Pose;
use App\Movement\Sailing;
use App\Movement\Shipping;
use App\Shipyard\Refits;
use Doctrine\DBAL\Connection;

/**
 * Called inside a validated toll refusal or menace, with the fleet, captain,
 * movement, voyage and any prior duel locked by the faction order.
 *
 * @phpstan-import-type Contact from Shipping
 * @phpstan-import-type MovementRow from MovementStore
 *
 * @phpstan-type Crews array{enemy: Contact, ally: ?Contact}
 */
final class Patrols
{
    public function __construct(
        private readonly Connection $db,
        private readonly Shipping $shipping,
        private readonly TollRules $tolls,
        private readonly Rules $rules,
        private readonly AtSea $atSea,
        private readonly DuelStore $store,
    ) {
    }

    public function nextDemand(int $endMs): int
    {
        return $endMs + $this->rules->duel['cooldownMs'];
    }

    /**
     * @param MovementRow|null $row
     * @param list<Contact>    $fleet
     *
     * @return Crews|null
     */
    public function crews(?array $row, array $fleet, int $target, int $now): ?array
    {
        if (!$row || $row['lease_until_ms'] <= $now) {
            return null;
        }
        $origin = $row['plan']->evaluate($now);
        if (!$this->rules->waters->allows($origin)) {
            return null;
        }
        $challenged = null;
        foreach ($fleet as $contact) {
            if (-$contact['ship']['id'] === $target && $contact['range'] <= $this->tolls->terms['challengeRangeM']) {
                $challenged = $contact;
                break;
            }
        }
        if (!isset($challenged)) {
            return null;
        }
        $position = $this->position($challenged, $now);
        $pirate = 'Pirates' === $challenged['ship']['faction'];
        if (!$this->rules->waters->allows($position) || ($pirate && !$challenged['ship']['armed'])) {
            return null;
        }
        // Only a scheduled armed merchant within reach of both the threat
        // and the merchant can defend a convoy. A threatened escort can reply.
        $escort = null;
        $radius = $this->rules->npc['escortRangeM'];
        foreach ($fleet as $candidate) {
            if ('Merchants' !== $candidate['ship']['faction'] || !$candidate['ship']['armed']
                || 'Convoy escort' !== $candidate['ship']['role'] || $candidate['range'] > $radius) {
                continue;
            }
            $pose = $this->position($candidate, $now);
            if (hypot($pose->x - $position->x, $pose->z - $position->z) <= $radius && $this->rules->waters->allows($pose)) {
                $escort = $candidate;
                break;
            }
        }
        if (!$pirate && !$escort) {
            return null;
        }
        // Verify both assignments in ID order before locking items and cargo.
        $selected = [$challenged['ship']['id'] => $challenged['ship']['revision']];
        if ($escort) {
            $selected[$escort['ship']['id']] = $escort['ship']['revision'];
        }
        ksort($selected);
        foreach ($selected as $id => $revision) {
            $current = $this->db->fetchOne('SELECT revision FROM merchant_assignment WHERE npc_id = ? ORDER BY revision DESC LIMIT 1 FOR UPDATE', [$id]);
            if ((int) $current !== $revision) {
                throw new MarketRefusal('out_of_range', 'The crew has changed course. Check nearby ships.');
            }
        }

        return ['enemy' => $pirate ? $challenged : $escort, 'ally' => $pirate ? $escort : null];
    }

    /**
     * @param MovementRow|null $row
     * @param Crews|null       $crews
     *
     * @return array<string,mixed>|null
     */
    public function engage(CaptainState $state, ?array $row, ?Duel $prior, ?array $crews, int $now): ?array
    {
        if (!$crews || !$row || $prior?->accepted() || $row['hull_id'] !== $state->activeHull
            || ($row['refits'] ?? 0) !== Refits::of($state)) {
            return null;
        }
        if ($prior) {
            $this->atSea->interrupt($prior, $now);
        }
        $origin = $row['plan']->evaluate($now);
        $start = $now + $this->rules->npc['countdownMs'];
        $end = $start + $this->rules->npc['fightMs'];
        $player = new Duelist(
            $state->name, $state->activeHull, Refits::of($state), min($state->hold['powder'] ?? 0, $state->hold['shot'] ?? 0),
            $this->rules->duel['hull'], $row['plan'], $row['lease_until_ms'],
        );
        $player->survey($this->rules, $now);
        $role = 'Pirates' === $crews['enemy']['ship']['faction'] ? 'pirate' : 'escort';
        $enemy = $this->crew($crews['enemy'], $row['plan'], $now, $end);
        $guard = $crews['ally'] ? $this->crew($crews['ally'], $row['plan'], $now, $end) : null;
        $npc = new Pursuit($role, ['x' => $origin->x, 'z' => $origin->z], $now, $guard);
        $fight = new Duel($player, $enemy, $now, 0, $now, startMs: $start, endMs: $end, npc: $npc);
        $fight->advance($this->rules, $now);
        $this->store->save($fight);

        return $this->atSea->snapshot($fight, $row['id'], $now);
    }

    /** @param Contact $contact */
    private function position(array $contact, int $now): Pose
    {
        $p = $this->shipping->position($contact['lane'], $contact['ship'], $now);
        // Timetables give ground knots. The planner scales water speed back
        // to world metres, so preserve the scheduled speed across the handover.
        $speed = $p['knots'] * Sailing::MS_PER_KNOT / $this->rules->data->voyage()->groundScale;

        return new Pose($p['x'], $p['z'], deg2rad($p['heading']), $speed);
    }

    /** @param Contact $contact */
    private function crew(array $contact, Plan $player, int $now, int $end): Duelist
    {
        $ship = $contact['ship'];
        $pose = $this->position($contact, $now);
        $initial = new Plan(-$ship['id'], $player->sceneId, 1, 0, $now, $pose,
            [new Leg(1000, 0, $pose->v, 1, 1)], $now + 1000, 'open', $player->wind, Intent::hold($pose->h));
        $pairs = $this->rules->npc['gunPairs'];
        while ($pairs > 0 && !$this->rules->guns->battery($ship['hullId'], Refits::fourPounders($pairs))) {
            --$pairs;
        }

        return new Duelist($ship['name'], $ship['hullId'], Refits::fourPounders($pairs),
            $this->rules->npc['ammunitionPairs'], $this->rules->duel['hull'], $initial, $end);
    }
}
