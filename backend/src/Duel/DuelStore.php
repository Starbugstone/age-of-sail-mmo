<?php

declare(strict_types=1);

namespace App\Duel;

use App\Movement\Json;
use App\Movement\MovementException;
use App\Shipyard\Repairs;
use Doctrine\DBAL\ArrayParameterType;
use Doctrine\DBAL\Connection;
use Doctrine\DBAL\ParameterType;
use Psr\Log\LoggerInterface;

final class DuelStore
{
    public function __construct(
        private readonly Connection $db,
        private readonly Rules $rules,
        private readonly Repairs $repairs,
        private readonly LoggerInterface $logger,
    ) {
    }

    /** Indexed lookup, only when the regular sync budget is low. */
    public function allowsFastPoll(int $captain, int $now): bool
    {
        return (bool) $this->db->fetchOne(
            'SELECT 1 FROM movement_actor m JOIN duel d ON d.id = m.duel_id
             WHERE m.captain_id = ? AND m.lease_until_ms > ? AND d.resolved_ms IS NULL AND d.expires_ms > ?',
            [$captain, $now, $now],
        );
    }

    /**
     * Discover the lock set first. Once both actors are locked we check their identities,
     * membership, current plans, leases and roles again. An outsider gets no duel information.
     *
     * @return array{actor:int,captain:int,user:int}|false|null false for an NPC, null for a missing or foreign order
     */
    public function peer(int $captain, int $target, int $id): array|false|null
    {
        $other = $target
            ? $this->db->fetchAssociative('SELECT id, captain_id, user_id FROM movement_actor WHERE id = ? AND guest_key IS NULL', [$target])
            : $this->db->fetchAssociative('SELECT b.id, b.captain_id, b.user_id FROM duel d
                JOIN movement_actor a ON a.captain_id = ? AND a.id IN (d.challenger_id, d.defender_id)
                LEFT JOIN movement_actor b ON b.id = IF(a.id = d.challenger_id, d.defender_id, d.challenger_id)
                WHERE d.id = ?', [$captain, $id]);

        if (!$other) {
            return null;
        }

        return null === $other['id'] ? false : ['actor' => (int) $other['id'], 'captain' => (int) $other['captain_id'], 'user' => (int) $other['user_id']];
    }

    public function view(int $id): ?Duel
    {
        $json = $this->db->fetchOne('SELECT state FROM duel WHERE id = ?', [$id]);

        return $json ? Duel::restore($id, (string) $json) : null;
    }

    public function lock(int $id): ?Duel
    {
        if (!$this->db->isTransactionActive()) {
            throw new \LogicException('A duel requires locked movement rows.');
        }
        $json = $this->db->fetchOne('SELECT state FROM duel WHERE id = ? FOR UPDATE WAIT 2', [$id]);

        return $json ? Duel::restore($id, (string) $json) : null;
    }

    public function assign(int $actor, ?int $duel): void
    {
        $this->db->update('movement_actor', ['duel_id' => $duel], ['id' => $actor]);
    }

    /** Both captain locks are held. A live demand takes priority over an invitation. */
    public function toll(int $captain, int $other, int $now): bool
    {
        return (bool) $this->db->fetchOne(
            "SELECT 1 FROM pirate_toll WHERE captain_id IN (?, ?) AND status = 'open' AND deadline_ms > ? AND until_ms > ? LIMIT 1",
            [$captain, $other, $now, $now],
        );
    }

    /** A patrol holds its player's actor lock. Practice fights never write an owned hull. */
    public function save(Duel $fight): void
    {
        if (!$this->db->isTransactionActive()) {
            throw new \LogicException('A fight and its hull condition must commit together.');
        }
        $data = ['state' => $fight->record(), 'expires_ms' => $fight->endMs ?: $fight->expiresMs, 'resolved_ms' => $fight->resolvedMs ?: null];
        if ($fight->id) {
            $changed = $this->db->update('duel', $data, ['id' => $fight->id, 'resolved_ms' => null]);
            if ($changed && $fight->resolvedMs && null !== $fight->npc?->startHull) {
                $ship = $fight->challenger;
                $this->repairs->settle($ship->plan->actorId, $ship->hullId, $fight->npc->startHull, $ship->hull);
            }

            return;
        }
        $a = $fight->challenger->plan->actorId;
        $b = $fight->npc ? null : $fight->defender->plan->actorId;
        $this->db->insert('duel', ['challenger_id' => $a, 'defender_id' => $b] + $data);
        $fight->id = (int) $this->db->lastInsertId();
        $this->assign($a, $fight->id);
        if (null !== $b) {
            $this->assign($b, $fight->id);
        }
    }

    /** @return array<string,mixed>|null */
    public function replay(int $actor, string $command, string $hash): ?array
    {
        $stored = $this->db->fetchAssociative('SELECT request_hash, response FROM duel_action_receipt WHERE actor_id = ? AND command_id = ?', [$actor, $command]);
        if (!$stored) {
            return null;
        }
        if (!hash_equals((string) $stored['request_hash'], $hash)) {
            throw MovementException::of('idempotency_conflict');
        }

        return Json::decode((string) $stored['response']);
    }

    /** @param array<string,mixed> $answer */
    public function remember(int $id, int $actor, string $command, string $hash, array $answer): void
    {
        $this->db->insert('duel_action_receipt', [
            'duel_id' => $id, 'actor_id' => $actor, 'command_id' => $command,
            'request_hash' => $hash, 'response' => json_encode($answer, JSON_THROW_ON_ERROR),
        ]);
    }

    /** Finish abandoned pursuits through their lease before removing a day-old replay. */
    public function cleanup(int $now): int
    {
        $cutoff = $now - 86400000;
        $rows = $this->db->fetchAllAssociative(
            'SELECT id, challenger_id, defender_id, resolved_ms FROM duel WHERE expires_ms < ? ORDER BY expires_ms LIMIT 25',
            [$cutoff],
        );
        $ready = [];
        $retry = [];
        foreach ($rows as $row) {
            $id = (int) $row['id'];
            try {
                if (null !== $row['defender_id'] || null !== $row['resolved_ms']
                    || $this->finishAbandoned((int) $row['challenger_id'], $id, $now)) {
                    $ready[] = $id;
                }
            } catch (\UnexpectedValueException $e) {
                $retry[] = $id;
                $this->logger->error('Could not settle abandoned pursuit {id}. Retained for recovery.', ['id' => $id, 'exception' => $e]);
            }
        }

        if ($retry) {
            // Move failed replays out of the oldest batch for an hour. They
            // remain expired. The actual fight times live in the untouched state.
            $this->db->executeStatement(
                'UPDATE duel SET expires_ms = ? WHERE id IN (?) AND expires_ms < ? AND resolved_ms IS NULL AND defender_id IS NULL',
                [$cutoff + 3600000, $retry, $cutoff], [ParameterType::INTEGER, ArrayParameterType::INTEGER, ParameterType::INTEGER],
            );
        }

        return !$ready ? 0 : (int) $this->db->executeStatement(
            'DELETE FROM duel WHERE id IN (?) AND expires_ms < ? AND (defender_id IS NOT NULL OR resolved_ms IS NOT NULL)',
            [$ready, $cutoff], [ArrayParameterType::INTEGER, ParameterType::INTEGER],
        );
    }

    private function finishAbandoned(int $actor, int $id, int $now): bool
    {
        return $this->db->transactional(function () use ($actor, $id, $now) {
            // Same actor -> duel -> hull order as a returning captain. Skip a busy helm.
            if (!$this->db->fetchOne('SELECT id FROM movement_actor WHERE id = ? FOR UPDATE SKIP LOCKED', [$actor])) {
                return false;
            }
            $fight = $this->lock($id);
            if ($fight && !$fight->resolvedMs) {
                $fight->advance($this->rules, $now);
                $this->save($fight);
            }

            return (bool) $fight?->resolvedMs;
        });
    }
}
