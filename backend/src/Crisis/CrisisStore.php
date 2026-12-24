<?php

declare(strict_types=1);

namespace App\Crisis;

use Doctrine\DBAL\Connection;

/**
 * DBAL access to what captains brought to a town in trouble. `town_crisis` is the last shared row a
 * sale locks (docs/town-crises.md#storage-and-locks).
 *
 * @phpstan-type Tally array{goal:int,delivered:int,met:int|null,fleets:int}
 */
final class CrisisStore
{
    /** Named so that the index on scene and lease bounds the count. */
    private const SCENE = 'sea:mediterranean';
    private const WEEK_MS = 7 * 86400 * 1000;

    public function __construct(private readonly Connection $db)
    {
    }

    /** @return Tally|null null until somebody's request opened it */
    public function find(int $cycle, bool $lock = false): ?array
    {
        $row = $this->db->fetchAssociative('SELECT goal, delivered, met_tick, fleets FROM town_crisis WHERE cycle = ?'.($lock ? ' FOR UPDATE' : ''), [$cycle]);

        return false === $row ? null : self::tally($row);
    }

    /**
     * The shared count and one fleet's part, from the same moment: two reads could fall on either side of a sale.
     *
     * @return array{tally:Tally,yours:int}|null null until somebody's request opened it
     */
    public function seen(int $cycle, int $userId, bool $lock = false): ?array
    {
        $row = $this->db->fetchAssociative('SELECT c.goal, c.delivered, c.met_tick, c.fleets, h.units FROM town_crisis c LEFT JOIN town_crisis_help h ON h.cycle = c.cycle AND h.user_id = ? WHERE c.cycle = ?'.($lock ? ' FOR UPDATE' : ''), [$userId, $cycle]);

        return false === $row ? null : ['tally' => self::tally($row), 'yours' => (int) $row['units']];
    }

    /**
     * @param array<string,mixed> $row
     *
     * @return Tally
     */
    private static function tally(array $row): array
    {
        return [
            'goal' => (int) $row['goal'], 'delivered' => (int) $row['delivered'],
            'met' => null === $row['met_tick'] ? null : (int) $row['met_tick'], 'fleets' => (int) $row['fleets'],
        ];
    }

    /**
     * Opens a crisis with its goal, once: of two requests at the same moment the first one's goal
     * stands. The update clause takes the exclusive lock at once, where INSERT IGNORE would share it.
     * The last receipt before it bounds what the audit may expect of this row, also after the table
     * was dropped and made again in the middle of a crisis.
     */
    public function open(int $cycle, string $port, string $kind, int $goal): void
    {
        // Read by itself: inside the insert it would lock the end of the receipts against every other order.
        $last = (int) $this->db->fetchOne('SELECT MAX(id) FROM action_receipt');
        $this->db->executeStatement('INSERT INTO town_crisis (cycle, port_id, kind, goal, after_receipt) VALUES (?, ?, ?, ?, ?) ON DUPLICATE KEY UPDATE goal = goal', [$cycle, $port, $kind, $goal, $last]);
    }

    /** Fleets with a captain at sea in the last week, counted up to $most. */
    public function active(int $nowMs, int $most): int
    {
        return (int) $this->db->fetchOne('SELECT COUNT(*) FROM (SELECT DISTINCT user_id FROM movement_actor WHERE scene_id = ? AND lease_until_ms > ? AND user_id IS NOT NULL LIMIT '.$most.') seen', [self::SCENE, $nowMs - self::WEEK_MS]);
    }

    public function brought(int $cycle, int $userId, bool $lock = false): int
    {
        return (int) $this->db->fetchOne('SELECT units FROM town_crisis_help WHERE cycle = ? AND user_id = ?'.($lock ? ' FOR UPDATE' : ''), [$cycle, $userId]);
    }

    /** @param Tally $tally as it is after this delivery; the caller holds the crisis row */
    public function save(int $cycle, array $tally, int $userId, int $units): void
    {
        $this->db->executeStatement('INSERT INTO town_crisis_help (cycle, user_id, units) VALUES (?, ?, ?) ON DUPLICATE KEY UPDATE units = units + VALUES(units)', [$cycle, $userId, $units]);
        $this->db->update('town_crisis', ['delivered' => $tally['delivered'], 'met_tick' => $tally['met'], 'fleets' => $tally['fleets']], ['cycle' => $cycle]);
    }
}
