<?php

declare(strict_types=1);

namespace App\Economy;

use App\Captain\CaptainCatalog;
use Doctrine\DBAL\Connection;

/**
 * Checks the ledger invariants (backend/README.md#ledger-invariants) for a range of captains.
 * Read-only and bounded: the caller walks captain ids in batches. Implemented here: 1 (purse =
 * sum of silver lines), 2 (cargo = sum of cargo lines), 7 (no balance out of range, no empty
 * cargo row) and 8 (each balance_after = previous + delta), plus ids unknown to the catalogue.
 * Invariants 3 to 6 need trade, transfer and yard receipts and arrive with them.
 */
final class LedgerAudit
{
    public const BATCH = 500;

    public function __construct(
        private readonly Connection $db,
        private readonly CaptainCatalog $catalog,
    ) {
    }

    /** @return list<array{int, int}> inclusive captain id ranges of at most $batch captains */
    public function batches(int $batch = self::BATCH): array
    {
        $ranges = [];
        $after = 0;
        while (true) {
            $ids = array_map('intval', $this->db->fetchFirstColumn('SELECT id FROM captain WHERE id > ? ORDER BY id LIMIT '.max(1, $batch), [$after]));
            if ([] === $ids) {
                return $ranges;
            }
            $ranges[] = [$ids[0], $ids[\count($ids) - 1]];
            $after = $ids[\count($ids) - 1];
        }
    }

    /** @return list<string> one line per problem found among captains $from..$to */
    public function check(int $from, int $to): array
    {
        $problems = [];
        foreach ($this->db->fetchAllAssociative(
            "SELECT c.id, c.purse_minor, COALESCE(SUM(l.delta), 0) AS ledgered FROM captain c
             LEFT JOIN ledger_entry l ON l.captain_id = c.id AND l.account = 'purse' AND l.asset = 'silver'
             WHERE c.id BETWEEN ? AND ? GROUP BY c.id, c.purse_minor HAVING c.purse_minor <> ledgered",
            [$from, $to],
        ) as $r) {
            $problems[] = \sprintf('invariant 1: captain %d purse %s, ledger sum %s', $r['id'], $r['purse_minor'], $r['ledgered']);
        }

        foreach ($this->db->fetchAllAssociative(
            "SELECT k.captain_id, k.account, k.asset,
                    COALESCE((SELECT cc.units FROM captain_cargo cc WHERE cc.captain_id = k.captain_id AND cc.store = k.account AND cc.commodity_id = k.asset), 0) AS units,
                    COALESCE((SELECT SUM(l.delta) FROM ledger_entry l WHERE l.captain_id = k.captain_id AND l.account = k.account AND l.asset = k.asset), 0) AS ledgered
             FROM (
               SELECT captain_id, store AS account, commodity_id AS asset FROM captain_cargo WHERE captain_id BETWEEN ? AND ?
               UNION
               SELECT DISTINCT captain_id, account, asset FROM ledger_entry WHERE captain_id BETWEEN ? AND ? AND account IN ('hold', 'entrepot')
             ) k
             HAVING units <> ledgered",
            [$from, $to, $from, $to],
        ) as $r) {
            $problems[] = \sprintf('invariant 2: captain %d %s %s units %s, ledger sum %s', $r['captain_id'], $r['account'], $r['asset'], $r['units'], $r['ledgered']);
        }

        foreach ($this->db->fetchAllAssociative(
            'SELECT id, purse_minor FROM captain WHERE id BETWEEN ? AND ? AND purse_minor > ?',
            [$from, $to, Effects::MAX_BALANCE],
        ) as $r) {
            $problems[] = \sprintf('invariant 7: captain %d purse %s above the ceiling', $r['id'], $r['purse_minor']);
        }
        foreach ($this->db->fetchAllAssociative(
            'SELECT captain_id, store, commodity_id FROM captain_cargo WHERE captain_id BETWEEN ? AND ? AND units < 1',
            [$from, $to],
        ) as $r) {
            $problems[] = \sprintf('invariant 7: captain %d keeps an empty %s row for %s', $r['captain_id'], $r['store'], $r['commodity_id']);
        }

        foreach ($this->db->fetchAllAssociative(
            'SELECT id, captain_id, account, asset, delta, balance_after, prev FROM (
               SELECT id, captain_id, account, asset, delta, balance_after,
                      COALESCE(LAG(balance_after) OVER (PARTITION BY captain_id, account, asset ORDER BY id), 0) AS prev
               FROM ledger_entry WHERE captain_id BETWEEN ? AND ?
             ) t WHERE balance_after <> prev + delta OR delta = 0',
            [$from, $to],
        ) as $r) {
            $problems[] = \sprintf('invariant 8: ledger row %d (captain %d %s %s) balance_after %s, expected %s', $r['id'], $r['captain_id'], $r['account'], $r['asset'], $r['balance_after'], (int) $r['prev'] + (int) $r['delta']);
        }

        foreach ($this->db->fetchAllAssociative('SELECT id, active_hull FROM captain WHERE id BETWEEN ? AND ?', [$from, $to]) as $r) {
            if (null === $this->catalog->hull((string) $r['active_hull'])) {
                $problems[] = \sprintf('catalogue: captain %d sails unknown hull "%s"', $r['id'], $r['active_hull']);
            }
        }
        foreach ($this->db->fetchAllAssociative('SELECT DISTINCT captain_id, item_id FROM captain_ship_item WHERE captain_id BETWEEN ? AND ?', [$from, $to]) as $r) {
            if (null === $this->catalog->itemPrice((string) $r['item_id'])) {
                $problems[] = \sprintf('catalogue: captain %d owns unknown item "%s"', $r['captain_id'], $r['item_id']);
            }
        }
        foreach ($this->db->fetchAllAssociative('SELECT DISTINCT captain_id, commodity_id FROM captain_cargo WHERE captain_id BETWEEN ? AND ?', [$from, $to]) as $r) {
            if (null === $this->catalog->commodity((string) $r['commodity_id'])) {
                $problems[] = \sprintf('catalogue: captain %d holds unknown commodity "%s"', $r['captain_id'], $r['commodity_id']);
            }
        }

        return $problems;
    }

    /** @return list<string> every problem, walking all captains in batches */
    public function checkAll(int $batch = self::BATCH): array
    {
        $problems = [];
        foreach ($this->batches($batch) as [$from, $to]) {
            array_push($problems, ...$this->check($from, $to));
        }

        return $problems;
    }
}
