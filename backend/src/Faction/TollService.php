<?php

declare(strict_types=1);

namespace App\Faction;

use App\Captain\CaptainStore;
use App\Company\Officers;
use App\Duel\Patrols;
use App\Economy\CommandKey;
use App\Economy\Effects;
use App\Economy\LedgerLine;
use App\Market\MarketRefusal;
use App\Market\MarketService;
use App\Movement\MovementService;
use App\Movement\Shipping;
use App\Shipyard\Refits;
use Doctrine\DBAL\Exception\RetryableException;

/**
 * @phpstan-import-type Contact from Shipping
 * @phpstan-import-type Patrol from TollRules
 * @phpstan-import-type Vessel from \App\Movement\MerchantFleet
 * @phpstan-import-type CaptainRow from CaptainStore
 *
 * @phpstan-type Answer array{commandId:string,epoch:int,targetId:int,issuedMs:int,action:string}
 */
final class TollService
{
    public function __construct(
        private readonly CaptainStore $captains,
        private readonly SignalService $signals,
        private readonly MovementService $movement,
        private readonly Shipping $shipping,
        private readonly MarketService $market,
        private readonly TollRules $rules,
        private readonly SignalRules $factions,
        private readonly Patrols $patrols,
        private readonly Officers $officers,
    ) {
    }

    /** @param list<Contact> $contacts
     * @return array<string,mixed>|null
     */
    public function poll(int $user, int $captain, int $epoch, array $contacts, int $ms): ?array
    {
        $candidates = $this->rules->patrols($contacts, $ms);
        if (!$candidates) {
            return null;
        }
        // Repeat polls are snapshots. Only a new encounter or an answer needs economy locks.
        [$event, $candidate, $safe] = $this->inspect($captain, $candidates, $ms);
        if (null !== $event || null === $candidate) {
            return $event ?? ($safe ? ['safe' => $safe] : null);
        }
        try {
            return $this->resolve($user, $captain, $epoch);
        } catch (MarketRefusal) {
            // A busy economy must not interrupt helm updates. Next sync retries.
            return null;
        }
    }

    /** @param Answer $answer
     * @return array<string,mixed>
     */
    public function answer(int $user, int $captain, array $answer): array
    {
        return $this->resolve($user, $captain, $answer['epoch'], $answer) ?? throw new MarketRefusal('toll_closed', 'This demand is no longer open.');
    }

    /** @param Answer|null $answer
     * @return array<string,mixed>|null
     */
    private function resolve(int $user, int $id, int $epoch, ?array $answer = null): ?array
    {
        $db = $this->captains->connection();
        $db->executeStatement('SET SESSION innodb_lock_wait_timeout = 2');
        try {
            return $db->transactional(function () use ($db, $user, $id, $epoch, $answer): ?array {
                $standing = $this->signals->standing($user, true);
                $captain = $this->captains->lock($id, $user);
                $account = $this->captains->account($user);
                if (null === $captain || null === $account || $account['suspended']) {
                    return null;
                }
                if (null !== $answer) {
                    $key = CommandKey::of($answer['commandId'], 'toll', $answer);
                    $stored = $this->captains->findReceipt($id, $key->commandId);
                    if (null !== $stored) {
                        if (!hash_equals($stored['request_hash'], $key->requestHash)) {
                            throw new MarketRefusal('idempotency_conflict', 'That order number has been used.');
                        }

                        return $stored['response'];
                    }
                }
                if (!$this->factions->hostile('Pirates', $standing['reputation']) || null === ($position = $this->movement->tollPosition($id, $epoch))) {
                    return null;
                }
                [$pose, $now, $ship, $duel] = $position;
                $ms = (int) $now->format('Uv');
                $terms = $this->rules->terms;
                $fleet = $this->shipping->nearbyFleet($pose, $ms);
                $contacts = $this->rules->patrols($fleet, $ms);
                [$event, $candidate, $safe] = $this->inspect($id, $contacts, $ms, true);
                if (null === $answer) {
                    if (null !== $event || null === $candidate) {
                        return $event ?? ($safe ? ['safe' => $safe] : null);
                    }

                    return $this->issue($captain, $account['name'], $candidate, $safe, $now);
                }
                if (null === $event || 'open' !== $event['status'] || $event['targetId'] !== $answer['targetId'] || $event['issuedMs'] !== $answer['issuedMs']) {
                    return null;
                }
                $pay = 'pay' === $answer['action'];
                $crews = $pay ? null : $this->patrols->crews($ship, $fleet, $answer['targetId'], $ms);
                $state = $this->captains->loadLocked($captain, $account['name']);
                $debit = $pay ? $event['amountMinor'] : 0;
                $effects = new Effects(
                    purseDeltaMinor: -$debit,
                    receipt: ['action' => $answer['action'], 'patrol' => $event['name'], 'amountMinor' => $debit, 'purseMinor' => $state->purseMinor - $debit],
                    ledger: $pay ? [LedgerLine::silver(-$debit, 'sink:toll')] : [],
                );
                $fight = $this->patrols->engage($state, $ship, $duel, $crews, $ms);
                $changes = $pay ? ['status' => 'paid', 'until_ms' => $ms + $terms['safePassageMs']] : ['status' => 'refuse'];
                if ($fight) {
                    $changes['until_ms'] = max($event['issuedMs'] + $terms['sameShipMs'], $this->patrols->nextDemand($fight['endMs']));
                }
                $db->update('pirate_toll', $changes, ['captain_id' => $id, 'npc_id' => -$answer['targetId']]);

                return $this->market->settleToll($state, $effects, $key, $now, $fight);
            });
        } catch (RetryableException) {
            throw new MarketRefusal('busy', 'Sea traffic is busy. Retry the toll.', 503);
        }
    }

    /** A passing merchant can draw a new challenge but cannot cancel an existing quote in range.
     * @param list<Patrol> $contacts
     *
     * @return array{array{safe:list<int>,status:string,targetId:int,name:string,issuedMs:int,deadlineMs:int,amountMinor:int}|null,Vessel|null,list<int>}
     */
    private function inspect(int $id, array $contacts, int $ms, bool $lock = false): array
    {
        $safe = [];
        $event = $candidate = null;
        if (!$contacts) {
            return [null, null, []];
        }
        $ids = array_column(array_column($contacts, 'ship'), 'id');
        $rows = $this->captains->connection()->fetchAllAssociativeIndexed(
            'SELECT npc_id, issued_ms, deadline_ms, amount_minor, status FROM pirate_toll WHERE captain_id = ? AND until_ms > ? AND npc_id IN (?)'.($lock ? ' FOR UPDATE' : ''),
            [$id, $ms, $ids], [\Doctrine\DBAL\ParameterType::INTEGER, \Doctrine\DBAL\ParameterType::INTEGER, \Doctrine\DBAL\ArrayParameterType::INTEGER],
        );
        foreach ($contacts as $contact) {
            $ship = $contact['ship'];
            $npc = $ship['id'];
            $row = $rows[$npc] ?? null;
            if (null === $row) {
                if ($contact['challenging']) {
                    $candidate ??= $ship;
                }
                continue;
            }
            $status = (string) $row['status'];
            if ('paid' === $status || 'cargo' === $status) {
                $safe[] = -$npc;
            }
            if ($ms >= (int) $row['deadline_ms'] || 'skip' === $status || 'refuse' === $status) {
                continue;
            }
            if (null === $event || ('open' === $status && 'open' !== $event['status'])) {
                $event = ['status' => $status, 'targetId' => -$npc, 'name' => $ship['name'], 'issuedMs' => (int) $row['issued_ms'], 'deadlineMs' => (int) $row['deadline_ms'], 'amountMinor' => (int) $row['amount_minor']];
            }
        }

        return [null === $event ? null : ['safe' => $safe, ...$event], $candidate, $safe];
    }

    /** @param CaptainRow $captain
     * @param Vessel    $candidate
     * @param list<int> $safe
     *
     * @return array<string,mixed>|null
     */
    private function issue(array $captain, string $name, array $candidate, array $safe, \DateTimeImmutable $now): ?array
    {
        $db = $this->captains->connection();
        $id = $captain['id'];
        $ms = (int) $now->format('Uv');
        $terms = $this->rules->terms;
        $npc = $candidate['id'];
        $revision = $db->fetchOne('SELECT revision FROM merchant_assignment WHERE npc_id = ? ORDER BY revision DESC LIMIT 1 FOR UPDATE', [$npc]);
        if ((int) $revision !== $candidate['revision']) {
            return null;
        }
        $amount = 0;
        $status = 'skip';
        if (random_int(1, 1000000) <= $terms['tollChancePerChallenge'] * 1000000) {
            $state = $this->market->commission($this->captains->loadLocked($captain, $name), $now);
            $amount = $this->officers->toll($state->company, Refits::gunPairs(Refits::of($state)), $this->rules->quote($state->purseMinor));
            $status = 'open';
            if (0 === $amount) {
                $effects = $this->rules->seizure($state->hold, $candidate['name']);
                $status = 'skip';
                if ($effects->ledger) {
                    $status = 'cargo';
                    $amount = (int) ($effects->receipt['amountMinor'] ?? 0);
                    $this->market->settleToll($state, $effects, CommandKey::of("server:toll:$npc:$ms", 'toll', []), $now);
                    $safe[] = -$npc;
                }
            }
        }
        $deadline = $ms + $terms['tollDeadlineMs'];
        $until = $ms + ('cargo' === $status ? $terms['safePassageMs'] : $terms['sameShipMs']);
        $db->executeStatement('INSERT INTO pirate_toll (captain_id,npc_id,issued_ms,deadline_ms,amount_minor,status,until_ms) VALUES (?,?,?,?,?,?,?)
            ON DUPLICATE KEY UPDATE issued_ms=VALUES(issued_ms), deadline_ms=VALUES(deadline_ms), amount_minor=VALUES(amount_minor), status=VALUES(status), until_ms=VALUES(until_ms)', [$id, $npc, $ms, $deadline, $amount, $status, $until]);

        return ['safe' => $safe, 'status' => $status, 'targetId' => -$npc, 'name' => $candidate['name'], 'issuedMs' => $ms, 'deadlineMs' => $deadline, 'amountMinor' => $amount];
    }
}
