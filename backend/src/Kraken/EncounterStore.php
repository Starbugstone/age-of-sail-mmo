<?php

declare(strict_types=1);

namespace App\Kraken;

use App\Movement\Json;
use Doctrine\DBAL\ArrayParameterType;
use Doctrine\DBAL\Connection;
use Doctrine\DBAL\ParameterType;

/** @phpstan-import-type Window from Schedule */
final class EncounterStore
{
    public function __construct(private readonly Connection $db)
    {
    }

    /** A beaten Kraken stays under until its rest is over. */
    public function resting(int $window, int $beatenAfter): bool
    {
        return (bool) $this->db->fetchOne("SELECT 1 FROM encounter WHERE starts_ms = ? AND resolved_ms > ? AND JSON_VALUE(state, '$.result') = 'victory'", [$window, $beatenAfter]);
    }

    /**
     * The caller holds its actor row. One entry per captain per stay.
     *
     * @param non-empty-list<Window> $windows
     *
     * @return list<Window>
     */
    public function openTo(array $windows, int $actor, int $beatenAfter): array
    {
        $closed = $this->db->fetchFirstColumn(
            "SELECT e.starts_ms FROM encounter e LEFT JOIN encounter_participant p ON p.starts_ms = e.starts_ms AND p.actor_id = ?
             WHERE e.starts_ms IN (?) AND (p.actor_id IS NOT NULL OR (e.resolved_ms > ? AND JSON_VALUE(e.state, '$.result') = 'victory'))",
            [$actor, array_column($windows, 'startsMs'), $beatenAfter],
            [ParameterType::INTEGER, ArrayParameterType::INTEGER, ParameterType::INTEGER],
        );

        return array_values(array_filter($windows, static fn (array $w): bool => !in_array($w['startsMs'], array_map('intval', $closed), true)));
    }

    public function allowsFastPoll(int $captain): bool
    {
        return (bool) $this->db->fetchOne(
            "SELECT 1 FROM movement_actor m JOIN encounter e ON e.starts_ms = m.encounter_ms
             JOIN encounter_participant p ON p.starts_ms = e.starts_ms AND p.actor_id = m.id
             WHERE m.captain_id = ? AND e.resolved_ms IS NULL AND p.attempt = JSON_VALUE(e.state, '$.attempt')
               AND JSON_VALUE(p.state, '$.status') = 'fighting'", [$captain],
        );
    }

    public function lock(int $window, ?Encounter $open = null): ?Encounter
    {
        if (!$this->db->isTransactionActive()) {
            throw new \LogicException('An encounter needs a transaction.');
        }
        // Movement, relief jobs and combat orders share this lock. Bound the
        // initial insert as well as both locking reads on a busy hunting ground.
        $this->db->executeStatement('SET SESSION innodb_lock_wait_timeout = 2');
        if ($open) {
            $this->db->executeStatement(
                'INSERT INTO encounter (starts_ms, ends_ms, state) VALUES (?, ?, ?) ON DUPLICATE KEY UPDATE starts_ms = starts_ms',
                [$window, $open->endMs, $open->record()],
            );
        }

        return $this->load($window, true);
    }

    /**
     * An unchanged poll can use the enclosing transaction's consistent snapshot.
     * Any mutation must re-read the header and participants under lock first.
     *
     * @param-out bool $unpaid
     */
    public function view(int $window, ?bool &$unpaid = null): ?Encounter
    {
        $row = $this->db->fetchAssociative('SELECT state, (resolved_ms IS NOT NULL AND EXISTS (
            SELECT 1 FROM encounter_settlement WHERE starts_ms = ? AND paid_ms IS NULL
        )) unpaid FROM encounter WHERE starts_ms = ?', [$window, $window]);
        $unpaid = $row && (bool) $row['unpaid'];

        return $row ? $this->load($window, false, (string) $row['state']) : null;
    }

    /** A crew's result can still be on screen when the next crew starts its hunt. */
    public function previous(int $window, int $actor): ?Encounter
    {
        $json = $this->db->fetchOne("SELECT JSON_EXTRACT(e.event, '$.outcome')
            FROM encounter_participant p JOIN encounter_event e
              ON e.starts_ms = p.starts_ms AND e.seq = JSON_VALUE(p.state, '$.closingSeq')
            WHERE p.starts_ms = ? AND p.actor_id = ?", [$window, $actor]);

        return is_string($json) ? $this->load($window, false, $json) : null;
    }

    private function load(int $window, bool $lock, ?string $json = null): ?Encounter
    {
        $suffix = $lock ? ' FOR UPDATE' : '';
        $json ??= $this->db->fetchOne('SELECT state FROM encounter WHERE starts_ms = ?'.$suffix, [$window]);
        if (false === $json) {
            return null;
        }
        $fight = Encounter::restore((string) $json);
        foreach ($this->db->fetchAllAssociative('SELECT actor_id, state FROM encounter_participant WHERE starts_ms = ? AND attempt = ? ORDER BY actor_id'.$suffix, [$window, $fight->attempt]) as $row) {
            $fight->ships[(int) $row['actor_id']] = Participant::restore(Json::decode((string) $row['state']));
        }

        return $fight;
    }

    /** A first arrival may already have crossed the rim while waiting for the lock. */
    public function discardEmpty(int $window): void
    {
        $this->db->executeStatement('DELETE FROM encounter WHERE starts_ms = ? AND NOT EXISTS (SELECT 1 FROM encounter_participant WHERE starts_ms = ?)', [$window, $window]);
    }

    public function assign(int $actor, ?int $window): void
    {
        $this->db->executeStatement('UPDATE movement_actor SET encounter_ms = ? WHERE id = ?', [$window, $actor]);
    }

    public function save(Encounter $fight, ?int $changedPlan = null): void
    {
        $window = $fight->area['startsMs'];
        $changed = $changedPlan ? [$changedPlan => true] : [];
        $joined = [];
        if ($fight->events) {
            $this->db->executeStatement('UPDATE encounter SET state = ?, ends_ms = ?, resolved_ms = ? WHERE starts_ms = ?', [$fight->record(), $fight->endMs, $fight->resolvedMs ?: null, $window]);
            foreach ($fight->events as $event) {
                if ($fight->result && $event['seq'] === $fight->cursor) {
                    // Store the final header once. Participants keep its exact
                    // sequence, avoiding a scan of all earlier attempts.
                    $event['outcome'] = Json::decode($fight->record());
                    $changed += array_fill_keys(array_keys($fight->ships), true);
                }
                $this->db->insert('encounter_event', ['starts_ms' => $window, 'seq' => $event['seq'], 'at_ms' => $event['atMs'], 'event' => json_encode($event, JSON_THROW_ON_ERROR)]);
                if (in_array($event['kind'], ['break', 'breach'], true)) {
                    $changed += array_fill_keys(array_keys($fight->ships), true);
                } elseif ($event['actorId']) {
                    $changed[$event['actorId']] = true;
                    if ('join' === $event['kind']) {
                        $joined[$event['actorId']] = true;
                    }
                }
            }
        }
        foreach ($changed as $id => $_) {
            $key = ['starts_ms' => $window, 'actor_id' => $id];
            $state = ['state' => $fight->ships[$id]->record()];
            if (isset($joined[$id])) {
                $this->db->insert('encounter_participant', $key + ['attempt' => $fight->attempt] + $state);
            } else {
                $this->db->update('encounter_participant', $state, $key);
            }
        }
        if ($fight->events && $fight->result) {
            foreach ($fight->ships as $id => $ship) {
                $minor = $fight->prize($ship);
                $this->db->insert('encounter_settlement', [
                    'starts_ms' => $window, 'actor_id' => $id, 'status' => $ship->status, 'share_minor' => $minor, 'paid_ms' => $minor ? null : $fight->resolvedMs,
                ]);
            }
        }
        $fight->events = [];
    }

    public function pairs(int $captain): int
    {
        $cargo = $this->db->fetchAllKeyValue("SELECT commodity_id, units FROM captain_cargo WHERE captain_id = ? AND store = 'hold' AND commodity_id IN ('powder', 'shot')", [$captain]);

        return min((int) ($cargo['powder'] ?? 0), (int) ($cargo['shot'] ?? 0));
    }
}
