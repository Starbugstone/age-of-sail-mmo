<?php

declare(strict_types=1);

namespace App\Faction;

use App\Captain\CaptainStore;
use App\Economy\CommandKey;
use App\Market\MarketRefusal;
use App\Market\MarketService;
use App\Movement\Json;
use App\Movement\MovementService;
use App\Movement\Shipping;
use Doctrine\DBAL\Exception\RetryableException;

/**
 * @phpstan-import-type Standing from SignalRules
 *
 * @phpstan-type Order array{commandId:string,epoch:int,targetId:int,action:string,sequence:int}
 */
final class SignalService
{
    public function __construct(
        private readonly CaptainStore $captains,
        private readonly MarketService $market,
        private readonly MovementService $movement,
        private readonly Shipping $shipping,
        private readonly SignalRules $rules,
    ) {
    }

    /** At most one signal per cooldown, so a bounded tail covers every ship still waiting.
     * @return Standing
     */
    public function standing(int $captainId): array
    {
        $rows = $this->captains->connection()->fetchFirstColumn(
            "SELECT response FROM action_receipt WHERE captain_id = ? AND command = 'signal' ORDER BY id DESC LIMIT ".$this->rules->historyLimit(),
            [$captainId],
        );
        if (!$rows) {
            return SignalRules::NEUTRAL;
        }
        $recent = [];
        foreach ($rows as $raw) {
            $entry = Json::decode((string) $raw);
            $latest ??= $entry;
            $recent[] = ['targetId' => Json::int($entry['targetId']), 'appliedAtMs' => Json::int($entry['appliedAtMs'])];
        }

        return [
            'sequence' => Json::int($latest['sequence']), 'reputation' => Json::int($latest['reputation']),
            'paid' => Json::int($latest['paid']), 'appliedAtMs' => $recent[0]['appliedAtMs'], 'recent' => $recent,
        ];
    }

    /** @param Order $order
     * @return array<string,mixed>
     */
    public function send(int $userId, int $captainId, array $order): array
    {
        $db = $this->captains->connection();
        $key = CommandKey::of($order['commandId'], 'signal', $order);
        $db->executeStatement('SET SESSION innodb_lock_wait_timeout = 2');
        try {
            return $db->transactional(function () use ($db, $userId, $captainId, $order, $key): array {
                $captain = $this->captains->lock($captainId, $userId) ?? throw new MarketRefusal('captain_unknown', 'Select your captain again.');
                $account = $this->captains->account($userId);
                if (null === $account || $account['suspended']) {
                    throw new MarketRefusal('account_suspended', 'Account unavailable.', 403);
                }
                $stored = $this->captains->findReceipt($captainId, $key->commandId);
                if (null !== $stored) {
                    if (!hash_equals($stored['request_hash'], $key->requestHash)) {
                        throw new MarketRefusal('idempotency_conflict', 'That order number has been used.');
                    }

                    return $stored['response'];
                }
                $standing = $this->standing($captainId);
                if ($standing['sequence'] !== $order['sequence']) {
                    throw new MarketRefusal('standing_changed', 'Your standing changed. Check the latest terms.');
                }
                [$pose, $now] = $this->movement->signalPosition($captainId, $order['epoch']);
                $ms = (int) $now->format('Uv');
                foreach ($this->shipping->nearbyFleet($pose, $ms) as $contact) {
                    $ship = $contact['ship'];
                    if (-$ship['id'] !== $order['targetId']) {
                        continue;
                    }
                    // Verify the schedule snapshot against the current assignment under the admin writer's lock.
                    $revision = $db->fetchOne('SELECT revision FROM merchant_assignment WHERE npc_id = ? ORDER BY revision DESC LIMIT 1 FOR UPDATE', [$ship['id']]);
                    if ((int) $revision !== $ship['revision']) {
                        break;
                    }
                    $effects = $this->rules->signal($standing, $ms, $order['targetId'], $ship['faction'], $contact['range'], $order['action']);
                    $state = $this->captains->loadLocked($captain, $account['name']);

                    return $this->market->settleSignal($state, $effects, $key, $now);
                }
                throw new MarketRefusal('out_of_range', 'That ship is no longer in sight.');
            });
        } catch (RetryableException) {
            throw new MarketRefusal('busy', 'Sea traffic is busy. Retry the signal.', 503);
        }
    }
}
