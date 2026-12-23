<?php

declare(strict_types=1);

namespace App\Duel;

use App\Captain\CaptainState;
use App\Captain\CaptainStore;
use App\Economy\CommandAborted;
use App\Economy\CommandKey;
use App\Economy\Effects;
use App\Economy\LedgerLine;
use App\Kraken\SeaEncounter;
use App\Market\MarketService;
use App\Movement\Actor;
use App\Movement\MovementException;
use App\Movement\MovementStore;
use App\Movement\VoyageStore;
use App\Shipyard\Refits;
use Doctrine\DBAL\Exception\RetryableException;
use Psr\Clock\ClockInterface;

/** @phpstan-import-type MovementRow from MovementStore */
final class Orders
{
    public function __construct(
        private readonly CaptainStore $captains,
        private readonly MovementStore $movement,
        private readonly VoyageStore $voyages,
        private readonly DuelStore $store,
        private readonly Rules $rules,
        private readonly MarketService $market,
        private readonly SeaEncounter $kraken,
        private readonly ClockInterface $clock,
    ) {
    }

    /** @param array<array-key,mixed> $input
     * @return array<string,mixed>
     */
    public function submit(Actor $actor, array $input): array
    {
        $user = $actor->userId;
        $captain = $actor->captainId;
        if (!$user || !$captain) {
            throw MovementException::of('registered_only');
        }
        $order = Order::parse($input);
        $peer = $this->store->peer($captain, $order->target, $order->id);
        if (null === $peer || ($peer && ($peer['user'] === $user || $peer['captain'] === $captain))) {
            throw MovementException::of($order->target ? 'duel_peer' : 'duel_closed');
        }
        if (false === $peer && 'fire' !== $order->order) {
            throw MovementException::of('duel_stale');
        }
        $this->captains->connection()->executeStatement('SET SESSION innodb_lock_wait_timeout = 2');
        try {
            $answer = $this->movement->transactional(fn () => $this->command($order, $captain, $user, $peer));
        } catch (RetryableException) {
            throw CommandAborted::busy();
        }
        // A refused late shot may have resolved a previous volley. Commit that result.
        if (is_string($answer)) {
            throw MovementException::of($answer);
        }

        return $answer;
    }

    /**
     * @param array{actor:int,captain:int,user:int}|false $peer
     *
     * @return array<string,mixed>|string
     */
    private function command(Order $order, int $captain, int $user, array|false $peer): array|string
    {
        $other = $peer['captain'] ?? 0;
        $owners = [$captain => $user];
        if ($peer) {
            $owners[$other] = $peer['user'];
        }
        ksort($owners);
        // Same order as a bilateral market note. Each lock set is complete before
        // acquiring the next one. Sync takes only its own movement row then the duel.
        foreach ($owners as $id => $owner) {
            $roots[$id] = $this->captains->lock($id, $owner) ?? throw MovementException::of('duel_peer');
        }
        foreach ($owners as $id => $owner) {
            $ships[$id] = $this->movement->lock($id) ?? throw MovementException::of('duel_peer');
            if ($ships[$id]['user_id'] !== $owner) {
                throw MovementException::of('duel_peer');
            }
        }
        $actor = $ships[$captain]['id'];
        if ($ships[$captain]['epoch'] !== $order->epoch) {
            throw MovementException::of('superseded');
        }
        if ($peer && $ships[$other]['id'] !== $peer['actor']) {
            throw MovementException::of('duel_peer');
        }
        foreach ($ships as $id => $ship) {
            $voyages[$id] = $this->voyages->lock($ship['id']);
        }
        $caller = $this->captains->account($user);
        if (!$caller || $caller['suspended']) {
            throw CommandAborted::accountSuspended();
        }
        $hash = $order->hash();
        if (null !== ($stored = $this->store->replay($actor, $order->command, $hash))) {
            return $stored;
        }

        foreach ($owners as $id => $owner) {
            $account = $id === $captain ? $caller : $this->captains->account($owner);
            if (!$account || $account['suspended']) {
                throw MovementException::of('duel_peer');
            }
            $states[$id] = $this->captains->loadLocked($roots[$id], $account['name']);
        }
        $ids = array_unique(array_filter(array_column($ships, 'duel_id')));
        sort($ids);
        $duels = [];
        foreach ($ids as $id) {
            $fight = $this->store->lock($id);
            if ($fight) {
                $duels[$id] = $fight;
            }
        }
        $time = $this->clock->now()->setTimezone(new \DateTimeZone('UTC'));
        $now = (int) $time->format('Uv');
        foreach ($ships as $row) {
            $now = max($now, $row['plan']->t0, $row['updated_at_ms']);
        }
        foreach ($duels as $existing) {
            $now = max($now, $existing->throughMs);
        }
        if ($ships[$captain]['lease_until_ms'] <= $now) {
            return 'lease_expired';
        }
        if ('invite' === $order->order) {
            if ($ships[$other]['lease_until_ms'] <= $now) {
                return 'duel_peer';
            }
            $a = $ships[$captain]['plan']->evaluate($now);
            $b = $ships[$other]['plan']->evaluate($now);
            if ($ships[$captain]['scene_id'] !== $ships[$other]['scene_id']
                || hypot($a->x - $b->x, $a->z - $b->z) > $this->rules->duel['inviteRangeM']) {
                return 'duel_distance';
            }
        }
        foreach ($duels as $duel) {
            $before = $duel->cursor;
            $duel->advance($this->rules, $now);
            if ($duel->cursor !== $before) {
                $this->store->save($duel);
            }
        }

        if ($order->id) {
            $duel = $duels[$order->id] ?? null;
            if (!$duel || $duel->resolvedMs || ($ships[$captain]['duel_id'] ?? null) !== $order->id
                || (bool) $duel->npc !== (false === $peer) || ($peer && ($ships[$other]['duel_id'] ?? null) !== $order->id)) {
                return 'duel_closed';
            }
            if ($duel->accepted() && 'fire' !== $order->order) {
                return 'duel_stale';
            }
        } else {
            foreach ($duels as $previous) {
                if (!$previous->resolvedMs) {
                    return 'duel_busy';
                }
                // A declined or withdrawn offer cools down only its sender. Check
                // both roles so a cooled-down ship cannot reset the timer by
                // accepting a third captain's challenge in the meantime.
                $applies = $previous->startMs || in_array($previous->challenger->plan->actorId, [$actor, $peer['actor'] ?? 0], true);
                if ($applies && $now < $previous->resolvedMs + $this->rules->duel['cooldownMs']) {
                    return 'duel_cooldown';
                }
            }
        }

        if (in_array($order->order, ['invite', 'accept'], true) && $this->store->toll($captain, $other, $now)) {
            return 'duel_toll';
        }
        $opened = 0;
        if ('invite' === $order->order) {
            $members = [];
            foreach ([$captain, $other] as $id) {
                $sailing = VoyageStore::SAILING === ($voyages[$id]['status'] ?? null);
                $reason = $this->ineligible($ships[$id], $states[$id], $sailing, $now, true);
                if ($reason) {
                    // The other captain's private hold is not a cargo scanner.
                    return $id === $other && 'duel_ammo' === $reason ? 'duel_unavailable' : $reason;
                }
                $members[$id] = new Duelist(
                    $states[$id]->name, $ships[$id]['hull_id'], Refits::of($states[$id]), self::pairs($states[$id]),
                    $this->rules->duel['hull'], $ships[$id]['plan'], $ships[$id]['lease_until_ms'],
                );
                $members[$id]->survey($this->rules, $now);
            }
            $duel = new Duel($members[$captain], $members[$other], $now, $now + $this->rules->duel['inviteMs'], $now);
        } else {
            if (!isset($duel)) {
                return 'duel_closed';
            }
            if (in_array($order->order, ['accept', 'fire'], true)) {
                foreach ($ships as $id => $row) {
                    $sailing = VoyageStore::SAILING === ($voyages[$id]['status'] ?? null);
                    $s = $duel->member($row['id']);
                    $reason = $this->ineligible($row, $states[$id], $sailing, $now, 'accept' === $order->order);
                    if ($duel->npc && 'duel_guns' === $reason) {
                        return 'duel_guns';
                    }
                    if ($reason || $s->refits !== Refits::of($states[$id]) || $s->plan->rev !== $row['plan']->rev || $s->plan->epoch !== $row['epoch']) {
                        $duel->finish($now, 'interrupted');
                        $this->store->save($duel);

                        return 'duel_closed';
                    }
                    $s->pairs = self::pairs($states[$id]);
                }
            }
            $opened = $duel->order($this->rules, $actor, $order->revision, $order->order, $order->side, $now);
            if (is_string($opened)) {
                return $opened;
            }
        }
        $this->store->save($duel);
        if ($opened) {
            $this->debit($states[$captain], $duel, $order->revision, AtSea::eventTime($time, $now));
        }

        $answer = ['serverTimeMs' => $now, 'commandId' => $order->command, 'opened' => $opened,
            'duel' => $duel->snapshot($this->rules, $actor, $now)];
        $this->store->remember($duel->id, $actor, $order->command, $hash, $answer);

        return $answer;
    }

    private static function pairs(CaptainState $state): int
    {
        return min($state->hold['powder'] ?? 0, $state->hold['shot'] ?? 0);
    }

    /** @param MovementRow $row */
    private function ineligible(array $row, CaptainState $state, bool $sailing, int $now, bool $needsAmmo): ?string
    {
        return match (true) {
            $row['lease_until_ms'] <= $now, isset($row['guest_key']), isset($row['removed_at_ms']) => 'duel_peer',
            isset($row['town_walk']), !$this->rules->waters->allows($row['plan']->evaluate($now)) => 'duel_waters',
            $sailing, $row['anchored'], isset($row['cast_ms']) => 'duel_helm',
            $this->kraken->engaged($row) => 'duel_busy',
            $row['hull_id'] !== $state->activeHull, Refits::fitted($row['refits'] ?? 0) !== Refits::of($state),
            !$this->rules->guns->battery($state->activeHull, Refits::of($state)) => 'duel_guns',
            $needsAmmo && !self::pairs($state) => 'duel_ammo',
            default => null,
        };
    }

    private function debit(CaptainState $state, Duel $duel, int $revision, \DateTimeImmutable $time): void
    {
        $details = ['duelId' => $duel->id, 'invitedMs' => $duel->invitedMs, 'revision' => $revision, 'pairs' => 1];
        if ($duel->npc) {
            $details['npc'] = $duel->defender->plan->actorId;
        }
        $effects = new Effects(cargoDeltas: ['hold' => ['powder' => -1, 'shot' => -1]], receipt: $details, ledger: [
            new LedgerLine('hold', 'powder', -1, 'sink:duel'),
            new LedgerLine('hold', 'shot', -1, 'sink:duel'),
        ]);
        $key = CommandKey::of('server:duel:'.$duel->invitedMs.':'.$duel->id.':'.$revision, 'duel_ammo', $details);
        $this->market->settleDuelAmmunition($state, $effects, $key, $time);
    }
}
