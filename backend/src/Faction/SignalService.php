<?php

declare(strict_types=1);

namespace App\Faction;

use App\Captain\CaptainStore;
use App\Duel\Patrols;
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
        private readonly Patrols $patrols,
    ) {
    }

    /** @return Standing */
    public function standing(int $userId, bool $lock = false): array
    {
        $db = $this->captains->connection();
        if ($lock) {
            // Create the neutral row on first use. A concurrent first signal waits on the same key.
            $db->executeStatement(
                "INSERT INTO fleet_standing (user_id, reputation, paid, signal_sequence, applied_at_ms, recent) VALUES (?, 0, 0, 0, 0, '[]') ON DUPLICATE KEY UPDATE user_id = user_id",
                [$userId],
            );
        }
        $row = $db->fetchAssociative('SELECT * FROM fleet_standing WHERE user_id = ?'.($lock ? ' FOR UPDATE' : ''), [$userId]);
        if (false === $row) {
            return SignalRules::NEUTRAL;
        }
        $recent = [];
        foreach (Json::decode((string) $row['recent']) as $value) {
            $entry = Json::arr($value);
            $recent[] = ['targetId' => Json::int($entry['targetId']), 'appliedAtMs' => Json::int($entry['appliedAtMs'])];
        }

        return [
            'sequence' => (int) $row['signal_sequence'], 'reputation' => (int) $row['reputation'],
            'paid' => (int) $row['paid'], 'appliedAtMs' => (int) $row['applied_at_ms'], 'recent' => $recent,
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
                $standing = $this->standing($userId, lock: true);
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
                if ($standing['sequence'] !== $order['sequence']) {
                    throw new MarketRefusal('standing_changed', 'Your standing changed. Check the latest terms.');
                }
                [$pose, $now, $row, $duel] = $this->movement->signalPosition($captainId, $order['epoch']);
                if ($duel && isset($duel->diversions()[$order['targetId']])) {
                    throw new MarketRefusal('out_of_range', 'That crew is already fighting.');
                }
                $ms = (int) $now->format('Uv');
                $fleet = $this->shipping->nearbyFleet($pose, $ms);
                foreach ($fleet as $contact) {
                    $ship = $contact['ship'];
                    if (-$ship['id'] !== $order['targetId']) {
                        continue;
                    }
                    $effects = $this->rules->signal($standing, $ms, $order['targetId'], $ship['faction'], $contact['range'], $order['action']);
                    $crews = 'menace' === $order['action'] && 'Pirates' === $this->rules->side((int) ($effects->receipt['reputation'] ?? 0))
                        ? $this->patrols->crews($row, $fleet, $order['targetId'], $ms) : null;
                    if (!$crews) {
                        // Patrols already verified the target with the escort when both were selected.
                        $revision = $db->fetchOne('SELECT revision FROM merchant_assignment WHERE npc_id = ? ORDER BY revision DESC LIMIT 1 FOR UPDATE', [$ship['id']]);
                        if ((int) $revision !== $ship['revision']) {
                            break;
                        }
                    }
                    $state = $this->captains->loadLocked($captain, $account['name']);
                    $fight = $this->patrols->engage($state, $row, $duel, $crews, $ms);
                    $receipt = $this->market->settleSignal($state, $effects, $key, $now, $fight);
                    $recent = [['targetId' => $order['targetId'], 'appliedAtMs' => $ms], ...$standing['recent']];
                    $db->update('fleet_standing', [
                        'signal_sequence' => $receipt['sequence'], 'reputation' => $receipt['reputation'],
                        'paid' => $receipt['paid'], 'applied_at_ms' => $ms,
                        'recent' => json_encode(\array_slice($recent, 0, $this->rules->historyLimit()), \JSON_THROW_ON_ERROR),
                    ], ['user_id' => $userId]);

                    return $receipt;
                }
                throw new MarketRefusal('out_of_range', 'That ship is no longer in sight.');
            });
        } catch (RetryableException) {
            throw new MarketRefusal('busy', 'Sea traffic is busy. Retry the signal.', 503);
        }
    }
}
