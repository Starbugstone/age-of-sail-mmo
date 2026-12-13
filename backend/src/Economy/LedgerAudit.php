<?php

declare(strict_types=1);

namespace App\Economy;

use App\Captain\CaptainCatalog;
use Doctrine\DBAL\Connection;

/**
 * Checks the ledger invariants (backend/README.md#ledger-invariants) for a range of captains.
 * Read-only and bounded: the caller walks captain ids in batches. All eight invariants, plus ids
 * unknown to the catalogue: 1 purse = sum of silver lines; 2 cargo = sum of cargo lines;
 * 3 transfers conserve cargo and touch no silver; 4 trades move side x price x quantity
 * (price from the price book when the receipt's rules version is current); 5 yard orders pay the
 * recorded price and add the item; 6 silver and cargo appear and vanish only at their sources;
 * 7 no balance out of range, no empty cargo row; 8 each balance_after = previous + delta.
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

        array_push($problems, ...$this->transfers($from, $to), ...$this->trades($from, $to), ...$this->yardOrders($from, $to), ...$this->sources($from, $to));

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

    /** @return list<string> invariant 3 */
    private function transfers(int $from, int $to): array
    {
        $problems = [];
        foreach ($this->db->iterateAssociative(
            "SELECT r.id, r.captain_id, l.asset,
                    SUM(CASE WHEN l.account IN ('hold', 'entrepot') THEN l.delta ELSE 0 END) AS cargo,
                    SUM(l.account = 'purse') AS purse_lines
             FROM action_receipt r JOIN ledger_entry l ON l.receipt_id = r.id
             WHERE r.captain_id BETWEEN ? AND ? AND r.command = 'transfer'
             GROUP BY r.id, r.captain_id, l.asset HAVING cargo <> 0 OR purse_lines > 0",
            [$from, $to],
        ) as $r) {
            $problems[] = \sprintf('invariant 3: captain %d transfer receipt %d moves %s by %s (%d purse line(s))', $r['captain_id'], $r['id'], $r['asset'], $r['cargo'], $r['purse_lines']);
        }

        return $problems;
    }

    /** @return list<string> invariant 4 */
    private function trades(int $from, int $to): array
    {
        $problems = [];
        $current = $this->catalog->rulesVersion();
        foreach ($this->db->iterateAssociative(
            "SELECT r.id, r.captain_id, r.response,
                    COALESCE(SUM(CASE WHEN l.account = 'purse' THEN l.delta END), 0) AS purse,
                    COALESCE(SUM(CASE WHEN l.account = 'hold' AND l.asset = JSON_VALUE(r.response, '$.commodityId') THEN l.delta END), 0) AS hold,
                    COALESCE(SUM(l.account = 'entrepot' OR (l.account = 'hold' AND l.asset <> JSON_VALUE(r.response, '$.commodityId'))), 0) AS other
             FROM action_receipt r LEFT JOIN ledger_entry l ON l.receipt_id = r.id
             WHERE r.captain_id BETWEEN ? AND ? AND r.command = 'trade'
             GROUP BY r.id, r.captain_id, r.response",
            [$from, $to],
        ) as $r) {
            $t = json_decode((string) $r['response'], true, 32, \JSON_THROW_ON_ERROR);
            $t = \is_array($t) ? $t : [];
            $sign = match ($t['side'] ?? null) {
                'buy' => 1, 'sell' => -1, default => 0,
            };
            $quantity = \is_int($t['quantity'] ?? null) ? $t['quantity'] : 0;
            $unit = \is_int($t['unitPriceMinor'] ?? null) ? $t['unitPriceMinor'] : 0;
            $book = ($t['rulesVersion'] ?? null) === $current && \is_string($t['settlementId'] ?? null) && \is_string($t['commodityId'] ?? null)
                ? $this->catalog->price($t['settlementId'], $t['commodityId'])
                : null;
            $bookUnit = null === $book ? $unit : (1 === $sign ? $book['buy'] : $book['sell']);
            if (0 === $sign || 0 === $quantity || $unit !== $bookUnit || (int) $r['purse'] !== -$sign * $unit * $quantity || (int) $r['hold'] !== $sign * $quantity || (int) $r['other'] > 0) {
                $problems[] = \sprintf('invariant 4: captain %d trade receipt %d purse %s, hold %s, for %s %d at %d (book %d)', $r['captain_id'], $r['id'], $r['purse'], $r['hold'], $t['side'] ?? '?', $quantity, $unit, $bookUnit);
            }
        }

        return $problems;
    }

    /** @return list<string> invariant 5 */
    private function yardOrders(int $from, int $to): array
    {
        $problems = [];
        foreach ($this->db->iterateAssociative(
            "SELECT r.id, r.captain_id, r.response,
                    COALESCE(SUM(CASE WHEN l.account = 'purse' THEN l.delta END), 0) AS purse,
                    COALESCE(SUM(l.account <> 'purse'), 0) AS other,
                    (SELECT i.price_paid_minor FROM captain_ship_item i WHERE i.captain_id = r.captain_id AND i.item_id = JSON_VALUE(r.response, '$.itemId')) AS item_price
             FROM action_receipt r LEFT JOIN ledger_entry l ON l.receipt_id = r.id
             WHERE r.captain_id BETWEEN ? AND ? AND r.command = 'yard'
             GROUP BY r.id, r.captain_id, r.response",
            [$from, $to],
        ) as $r) {
            $y = json_decode((string) $r['response'], true, 32, \JSON_THROW_ON_ERROR);
            $y = \is_array($y) ? $y : [];
            $paid = \is_int($y['pricePaidMinor'] ?? null) ? $y['pricePaidMinor'] : -1;
            $purchased = true === ($y['purchased'] ?? null);
            $itemOk = null !== $r['item_price'] && (!$purchased || (int) $r['item_price'] === $paid);
            if ((int) $r['purse'] !== -$paid || (int) $r['other'] > 0 || !$itemOk || (!$purchased && 0 !== $paid)) {
                $problems[] = \sprintf('invariant 5: captain %d yard receipt %d purse %s for price %d, item %s', $r['captain_id'], $r['id'], $r['purse'], $paid, null === $r['item_price'] ? 'missing' : 'paid '.$r['item_price']);
            }
        }
        foreach ($this->db->fetchAllAssociative(
            "SELECT c.id,
                    (SELECT COUNT(*) FROM captain_ship_item i WHERE i.captain_id = c.id) AS items,
                    (SELECT COUNT(*) FROM action_receipt r WHERE r.captain_id = c.id AND r.command = 'yard' AND JSON_CONTAINS(r.response, 'true', '$.purchased')) AS bought
             FROM captain c WHERE c.id BETWEEN ? AND ? AND c.revision > 0 HAVING items <> bought + 1",
            [$from, $to],
        ) as $r) {
            $problems[] = \sprintf('invariant 5: captain %d owns %d item(s) for %d purchase(s) and the starter hull', $r['id'], $r['items'], $r['bought']);
        }

        return $problems;
    }

    /** @return list<string> invariant 6 */
    private function sources(int $from, int $to): array
    {
        $problems = [];
        foreach ($this->db->iterateAssociative(
            "SELECT l.id, l.captain_id, l.account, l.asset, l.delta, l.counterparty, r.command
             FROM ledger_entry l JOIN action_receipt r ON r.id = l.receipt_id
             WHERE l.captain_id BETWEEN ? AND ? AND NOT (
                  (l.account = 'purse' AND l.delta > 0 AND ((l.counterparty = 'grant:start' AND r.command = 'create') OR (l.counterparty LIKE 'market:%' AND r.command = 'trade')))
               OR (l.account = 'purse' AND l.delta < 0 AND ((l.counterparty LIKE 'market:%' AND r.command = 'trade') OR (l.counterparty LIKE 'yard:%' AND r.command = 'yard')))
               OR (l.account = 'hold' AND l.counterparty LIKE 'market:%' AND r.command = 'trade')
               OR (l.account IN ('hold', 'entrepot') AND l.counterparty = 'store:transfer' AND r.command = 'transfer'))",
            [$from, $to],
        ) as $r) {
            $problems[] = \sprintf('invariant 6: captain %d ledger row %d moves %s %s by %s via "%s" in a %s receipt', $r['captain_id'], $r['id'], $r['account'], $r['asset'], $r['delta'], $r['counterparty'], $r['command']);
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
