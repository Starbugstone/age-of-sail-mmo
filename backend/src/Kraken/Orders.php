<?php

declare(strict_types=1);

namespace App\Kraken;

use App\Captain\CaptainStore;
use App\Economy\CommandAborted;
use App\Economy\CommandInput;
use App\Economy\CommandKey;
use App\Economy\Effects;
use App\Economy\LedgerLine;
use App\Market\MarketService;
use App\Movement\Actor;
use App\Movement\Json;
use App\Movement\MovementException;
use App\Movement\MovementStore;
use App\Movement\VoyageStore;
use App\Shipyard\Guns;
use App\Shipyard\Refits;
use Doctrine\DBAL\Exception\RetryableException;
use Psr\Clock\ClockInterface;

final class Orders
{
    public function __construct(
        private readonly CaptainStore $captains,
        private readonly MovementStore $movement,
        private readonly VoyageStore $voyages,
        private readonly EncounterStore $store,
        private readonly Schedule $schedule,
        private readonly Guns $guns,
        private readonly MarketService $market,
        private readonly ClockInterface $clock,
    ) {
    }

    /** @param array<array-key,mixed> $input
     * @return array<string,mixed>
     */
    public function submit(Actor $actor, array $input): array
    {
        try {
            return $this->command($actor, $input);
        } catch (RetryableException) {
            throw CommandAborted::busy();
        }
    }

    /** @param array<array-key,mixed> $input
     * @return array<string,mixed>
     */
    private function command(Actor $actor, array $input): array
    {
        $user = $actor->userId;
        $captain = $actor->captainId;
        if (!$user || !$captain) {
            throw MovementException::of('registered_only');
        }
        $command = CommandInput::commandKey($input['commandId'] ?? null);
        $window = $input['id'] ?? null;
        $epoch = $input['epoch'] ?? null;
        $revision = $input['revision'] ?? null;
        $order = $input['order'] ?? null;
        if (5 !== count($input) || !$command || !is_int($window) || $window <= 0 || !is_int($epoch) || $epoch <= 0
            || !is_int($revision) || $revision <= 0 || !in_array($order, ['fire', 'brace', 'repair'], true)) {
            throw MovementException::invalid(['body' => 'Expected epoch, id, revision, commandId and fire, brace or repair.']);
        }
        $hash = CommandKey::hash('kraken', compact('window', 'epoch', 'revision', 'order'));
        $this->captains->connection()->executeStatement('SET SESSION innodb_lock_wait_timeout = 2');
        $answer = $this->movement->transactional(function () use ($user, $captain, $window, $epoch, $command, $revision, $order, $hash): array|string {
            $root = $this->captains->lock($captain, $user) ?? throw MovementException::of('not_joined');
            $row = $this->movement->lock($captain) ?? throw MovementException::of('not_joined');
            if ($row['epoch'] !== $epoch) {
                throw MovementException::of('superseded');
            }
            $id = $row['id'];
            $this->voyages->lock($id);
            $account = $this->captains->account($user);
            if (!$account || $account['suspended']) {
                throw CommandAborted::accountSuspended();
            }
            $db = $this->captains->connection();
            $receipt = $db->fetchAssociative('SELECT request_hash, response FROM encounter_action_receipt WHERE starts_ms = ? AND actor_id = ? AND command_id = ?', [$window, $id, $command]);
            if ($receipt) {
                if (!hash_equals((string) $receipt['request_hash'], $hash)) {
                    throw MovementException::of('idempotency_conflict');
                }

                return Json::decode((string) $receipt['response']);
            }
            if (($row['encounter_ms'] ?? null) !== $window) {
                throw MovementException::of('encounter_closed');
            }
            $state = $this->captains->loadLocked($root, $account['name']);
            $fight = $this->store->lock($window) ?? throw MovementException::of('encounter_closed');
            $time = $this->clock->now()->setTimezone(new \DateTimeZone('UTC'));
            $now = max($fight->lastEventMs, (int) $time->format('Uv'));
            $fight->advance($this->schedule, $now);
            $s = $fight->ships[$id] ?? null;
            $pairs = min($state->hold['powder'] ?? 0, $state->hold['shot'] ?? 0);
            if ($row['lease_until_ms'] <= $now) {
                $code = 'lease_expired';
            } elseif (!$s || $s->refits !== Refits::of($state) || $s->plan->rev !== $row['plan']->rev) {
                $code = 'encounter_closed';
            } else {
                $code = $fight->order($this->schedule, $this->guns, $id, $revision, $order, $now, $pairs);
            }
            $this->store->save($fight);
            if (is_string($code)) {
                return $code;
            }
            if ($code) {
                $details = ['encounterId' => $window, 'revision' => $revision, 'pairs' => $code];
                $effects = new Effects(cargoDeltas: ['hold' => ['powder' => -$code, 'shot' => -$code]], receipt: $details, ledger: [
                    new LedgerLine('hold', 'powder', -$code, 'sink:kraken'),
                    new LedgerLine('hold', 'shot', -$code, 'sink:kraken'),
                ]);
                $key = CommandKey::of('server:kraken:'.$window.':'.$revision, 'kraken_ammo', $details);
                $this->market->settleAmmunition($state, $effects, $key, $time);
            }
            $response = ['serverTimeMs' => $now, 'commandId' => $command, 'opened' => $code,
                'salvo' => 'fire' === $order && $s ? $s->incoming : [],
                'battle' => $fight->snapshot($this->schedule, $this->guns, $id, $now, $pairs - $code)];
            $db->insert('encounter_action_receipt', [
                'starts_ms' => $window, 'actor_id' => $id, 'command_id' => $command, 'request_hash' => $hash,
                'response' => json_encode($response, JSON_THROW_ON_ERROR),
            ]);

            return $response;
        });
        if (is_string($answer)) {
            $this->settle($window);
            throw MovementException::of($answer);
        }

        return $answer;
    }

    /** A terminal transaction records all claims. Each purse credit then has its own lock root. */
    public function settle(int $window): void
    {
        $db = $this->captains->connection();
        $db->executeStatement('SET SESSION innodb_lock_wait_timeout = 2');
        $pending = $db->fetchAllAssociative('SELECT s.actor_id, m.captain_id, m.user_id
            FROM encounter_settlement s JOIN movement_actor m ON m.id = s.actor_id
            WHERE s.starts_ms = ? AND s.paid_ms IS NULL ORDER BY s.actor_id LIMIT 12', [$window]);
        foreach ($pending as $p) {
            try {
                $this->movement->transactional(function () use ($window, $p, $db): void {
                    $captain = $this->captains->lock((int) $p['captain_id'], (int) $p['user_id'], skipLocked: true);
                    if (!$captain) {
                        return;
                    }
                    $state = $this->captains->loadLocked($captain, '');
                    $share = (int) $db->fetchOne('SELECT share_minor FROM encounter_settlement WHERE starts_ms = ? AND actor_id = ? AND paid_ms IS NULL FOR UPDATE', [$window, $p['actor_id']]);
                    if (!$share || $state->purseMinor > Effects::MAX_BALANCE - $share) {
                        return;
                    }
                    $time = $this->clock->now()->setTimezone(new \DateTimeZone('UTC'));
                    $details = ['encounterId' => $window, 'silverMinor' => $share];
                    $effects = new Effects(purseDeltaMinor: $share, receipt: $details, ledger: [LedgerLine::silver($share, 'grant:kraken')]);
                    $key = CommandKey::of('server:prize:'.$window, 'kraken_prize', $details);
                    $this->market->settlePrize($state, $effects, $key, $time);
                    $db->update('encounter_settlement', ['paid_ms' => (int) $time->format('Uv')], ['starts_ms' => $window, 'actor_id' => $p['actor_id']]);
                });
            } catch (RetryableException) {
                // Claims are durable. Leave this one for the next poll or cron
                // without delaying the other winners.
                continue;
            }
        }
    }

    public function cleanup(int $now): int
    {
        $db = $this->captains->connection();
        foreach ($db->fetchFirstColumn('SELECT starts_ms FROM encounter WHERE resolved_ms IS NULL AND ends_ms <= ? ORDER BY ends_ms LIMIT 4', [$now]) as $window) {
            $this->movement->transactional(function () use ($window, $now): void {
                $fight = $this->store->lock((int) $window);
                if ($fight) {
                    $fight->advance($this->schedule, $now);
                    $this->store->save($fight);
                }
            });
        }
        foreach ($db->fetchFirstColumn('SELECT DISTINCT s.starts_ms FROM encounter_settlement s
            JOIN movement_actor m ON m.id = s.actor_id JOIN captain c ON c.id = m.captain_id
            WHERE s.paid_ms IS NULL AND c.purse_minor + s.share_minor <= ? ORDER BY s.starts_ms LIMIT 4', [Effects::MAX_BALANCE]) as $window) {
            $this->settle((int) $window);
        }

        return (int) $db->executeStatement('DELETE FROM encounter WHERE resolved_ms < ?
            AND NOT EXISTS (SELECT 1 FROM encounter_settlement s WHERE s.starts_ms = encounter.starts_ms AND s.paid_ms IS NULL)
            ORDER BY resolved_ms LIMIT 4', [$now - 90 * 86400000]);
    }
}
