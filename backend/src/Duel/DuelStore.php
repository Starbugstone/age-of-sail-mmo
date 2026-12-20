<?php

declare(strict_types=1);

namespace App\Duel;

use App\Movement\Json;
use App\Movement\MovementException;
use Doctrine\DBAL\Connection;

final class DuelStore
{
    public function __construct(private readonly Connection $db)
    {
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

    /** On creation all player actors are locked. Later writes only require the shared duel lock. */
    public function save(Duel $fight): void
    {
        $data = ['state' => $fight->record(), 'expires_ms' => $fight->endMs ?: $fight->expiresMs, 'resolved_ms' => $fight->resolvedMs ?: null];
        if ($fight->id) {
            $this->db->update('duel', $data, ['id' => $fight->id]);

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

    /** A day of replay, including abandoned invites. Durable inventory receipts are separate. */
    public function cleanup(int $now): int
    {
        return (int) $this->db->executeStatement('DELETE FROM duel WHERE expires_ms < ? ORDER BY expires_ms LIMIT 25', [$now - 86400000]);
    }
}
