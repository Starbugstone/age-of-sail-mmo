<?php

declare(strict_types=1);

namespace App\Economy;

use App\Captain\CaptainCatalog;
use App\Movement\Json;
use App\Shipyard\Refits;
use App\World\SharedData;
use Doctrine\DBAL\ArrayParameterType;
use Doctrine\DBAL\Connection;
use Doctrine\DBAL\ParameterType;

/**
 * Checks the ledger invariants (backend/README.md#ledger-invariants) for a range of captains.
 * Read-only and bounded: the caller walks captain ids in batches. All seven invariants, plus ids
 * unknown to the catalogue: 1 purse = sum of silver lines; 2 cargo = sum of cargo lines;
 * 3 market receipts move -/+ total silver and +/- units of their commodity in the hold, with
 * their port as counterparty, nothing else; 4 only the starter hull and paid refits; 5 silver and
 * cargo appear and vanish only at their sources; 6 no balance out of range, no empty cargo row;
 * 7 each balance_after = previous + delta. Once for all captains, 8: town crises add up (crises()).
 */
final class LedgerAudit
{
    public const BATCH = 500;

    public function __construct(
        private readonly Connection $db,
        private readonly CaptainCatalog $catalog,
        private readonly string $sharedDataDir,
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
            $problems[] = \sprintf('invariant 6: captain %d purse %s above the ceiling', $r['id'], $r['purse_minor']);
        }
        foreach ($this->db->fetchAllAssociative(
            'SELECT captain_id, store, commodity_id FROM captain_cargo WHERE captain_id BETWEEN ? AND ? AND units < 1',
            [$from, $to],
        ) as $r) {
            $problems[] = \sprintf('invariant 6: captain %d keeps an empty %s row for %s', $r['captain_id'], $r['store'], $r['commodity_id']);
        }

        foreach ($this->db->fetchAllAssociative(
            'SELECT id, captain_id, account, asset, delta, balance_after, prev FROM (
               SELECT id, captain_id, account, asset, delta, balance_after,
                      COALESCE(LAG(balance_after) OVER (PARTITION BY captain_id, account, asset ORDER BY id), 0) AS prev
               FROM ledger_entry WHERE captain_id BETWEEN ? AND ?
             ) t WHERE balance_after <> prev + delta OR delta = 0',
            [$from, $to],
        ) as $r) {
            $problems[] = \sprintf('invariant 7: ledger row %d (captain %d %s %s) balance_after %s, expected %s', $r['id'], $r['captain_id'], $r['account'], $r['asset'], $r['balance_after'], (int) $r['prev'] + (int) $r['delta']);
        }

        array_push($problems, ...$this->bank($from, $to), ...$this->marketOrders($from, $to), ...$this->items($from, $to), ...$this->sources($from, $to));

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

    /** @return list<string> */
    private function bank(int $from, int $to): array
    {
        $problems = [];
        foreach ($this->db->iterateAssociative(
            "SELECT r.id, r.command, r.response, COUNT(b.revision) AS entries,
                    SUM(IF(b.counterparty = 'purse', b.delta, 0)) AS transfer,
                    SUM(IF(b.counterparty = 'sink:fee', b.delta, 0)) AS fee,
                    SUM(IF(b.counterparty = 'sink:commission', b.delta, 0)) AS cost,
                    SUM(IF(b.revision = 1 AND CAST(b.balance_after AS SIGNED) <> b.delta, 1, 0)
                      + IF(b.revision > 1 AND (prev.revision IS NULL OR CAST(b.balance_after AS SIGNED) <> CAST(prev.balance_after AS SIGNED) + b.delta), 1, 0)
                      + IF(b.revision = f.revision AND b.balance_after <> f.balance_minor, 1, 0)) AS broken,
                    (SELECT SUM(l.delta) FROM ledger_entry l WHERE l.receipt_id = r.id AND l.account = 'purse') AS purse
             FROM action_receipt r JOIN captain c ON c.id = r.captain_id
             LEFT JOIN fleet_bank_entry b ON b.receipt_id = r.id AND b.user_id = c.user_id
             LEFT JOIN fleet_bank_entry prev ON prev.user_id = b.user_id AND prev.revision = b.revision - 1
             LEFT JOIN fleet_bank f ON f.user_id = c.user_id
             WHERE r.captain_id BETWEEN ? AND ? AND r.command IN ('deposit','withdraw','commission')
             GROUP BY r.id, r.command, r.response", [$from, $to],
        ) as $row) {
            $receipt = json_decode((string) $row['response'], true, 32, \JSON_THROW_ON_ERROR);
            $transfer = (int) ($receipt['amountMinor'] ?? 0) * ('deposit' === $row['command'] ? 1 : -1);
            $fee = (int) ($receipt['feeMinor'] ?? 0);
            $cost = (int) ($receipt['costMinor'] ?? 0);
            if ((int) $row['broken'] || (int) $row['entries'] !== \count(array_filter([$transfer, $fee, $cost]))
                || (int) $row['purse'] !== -$transfer || (int) $row['transfer'] !== $transfer
                || (int) $row['fee'] !== -$fee || (int) $row['cost'] !== -$cost) {
                $problems[] = 'Unbalanced bank receipt '.$row['id'];
            }
        }
        // Check the header even when its revision has no corresponding receipt.
        foreach ($this->db->fetchFirstColumn(
            'SELECT DISTINCT f.user_id FROM captain c JOIN fleet_bank f ON f.user_id = c.user_id
             LEFT JOIN fleet_bank_entry last_entry ON last_entry.user_id = f.user_id
               AND last_entry.revision = (SELECT MAX(e.revision) FROM fleet_bank_entry e WHERE e.user_id = f.user_id)
             WHERE c.id BETWEEN ? AND ? AND (f.revision <> COALESCE(last_entry.revision, 0)
                OR f.balance_minor <> COALESCE(last_entry.balance_after, 0))', [$from, $to],
        ) as $user) {
            $problems[] = 'Unbalanced fleet bank for account '.$user;
        }

        return $problems;
    }

    /** @return list<string> invariant 3 */
    private function marketOrders(int $from, int $to): array
    {
        $problems = [];
        foreach ($this->db->iterateAssociative(
            "SELECT r.id, r.captain_id, r.response,
                    COALESCE(SUM(CASE WHEN l.account = 'purse' THEN l.delta END), 0) AS purse,
                    COALESCE(SUM(CASE WHEN l.account = 'hold' AND l.asset = JSON_VALUE(r.response, '$.commodity') THEN l.delta END), 0) AS hold,
                    COALESCE(SUM(l.account = 'entrepot' OR (l.account = 'hold' AND l.asset <> JSON_VALUE(r.response, '$.commodity'))), 0) AS other,
                    COALESCE(SUM(l.counterparty <> CONCAT('market:', JSON_VALUE(r.response, '$.settlementId'))), 0) AS elsewhere
             FROM action_receipt r LEFT JOIN ledger_entry l ON l.receipt_id = r.id
             WHERE r.captain_id BETWEEN ? AND ? AND r.command = 'market'
             GROUP BY r.id, r.captain_id, r.response",
            [$from, $to],
        ) as $r) {
            $m = json_decode((string) $r['response'], true, 32, \JSON_THROW_ON_ERROR);
            $m = \is_array($m) ? $m : [];
            $sign = match ($m['side'] ?? null) {
                'buy' => 1, 'sell' => -1, default => 0,
            };
            $units = \is_int($m['units'] ?? null) ? $m['units'] : 0;
            $total = \is_int($m['total'] ?? null) ? $m['total'] : -1;
            // Receipts since live pricing carry the captain's limit; the fill never breaks it.
            $beyond = (\is_int($m['maxTotal'] ?? null) && $total > $m['maxTotal']) || (\is_int($m['minTotal'] ?? null) && $total < $m['minTotal']);
            if (0 === $sign || $units < 1 || $total < 0 || $beyond || (int) $r['purse'] !== -$sign * $total || (int) $r['hold'] !== $sign * $units || (int) $r['other'] > 0 || (int) $r['elsewhere'] > 0) {
                $problems[] = \sprintf('invariant 3: captain %d market receipt %d purse %s, hold %s, for %s %d for %d', $r['captain_id'], $r['id'], $r['purse'], $r['hold'], $m['side'] ?? '?', $units, $total);
            }
        }

        return $problems;
    }

    /** @return list<string> invariant 4 */
    private function items(int $from, int $to): array
    {
        $problems = [];
        $owned = $expected = [];
        $starter = $this->catalog->starterHull();
        foreach ($this->db->iterateAssociative(
            'SELECT c.id, i.item_id, i.price_paid_minor FROM captain c
             LEFT JOIN captain_ship_item i ON i.captain_id = c.id
             WHERE c.id BETWEEN ? AND ? AND c.revision > 0',
            [$from, $to],
        ) as $r) {
            $id = (int) $r['id'];
            $expected[$id] = [$starter => 0];
            $owned[$id] ??= [];
            if (null !== $r['item_id']) {
                $owned[$id][(string) $r['item_id']] = (int) $r['price_paid_minor'];
            }
        }
        foreach ($this->db->iterateAssociative(
            "SELECT r.id, r.captain_id, r.response, COUNT(l.id) AS entries, SUM(l.delta) AS paid
             FROM action_receipt r LEFT JOIN ledger_entry l ON l.receipt_id = r.id
             WHERE r.captain_id BETWEEN ? AND ? AND r.command = 'refit'
             GROUP BY r.id, r.captain_id, r.response",
            [$from, $to],
        ) as $r) {
            $id = (int) $r['captain_id'];
            $receipt = json_decode((string) $r['response'], true, 32, \JSON_THROW_ON_ERROR);
            $item = $receipt['itemId'] ?? null;
            $price = $receipt['total'] ?? null;
            if (!isset($expected[$id]) || !\is_string($item) || !Refits::known($item) || isset($expected[$id][$item])
                || !\is_int($price) || $price <= 0 || 1 !== (int) $r['entries'] || -$price !== (int) $r['paid']) {
                $problems[] = \sprintf('invariant 4: captain %d refit receipt %d needs one new item and one matching debit', $id, $r['id']);
                continue;
            }
            $expected[$id][$item] = $price;
        }
        foreach ($owned as $id => $items) {
            if (\count($items) !== \count($expected[$id]) || [] !== array_diff_assoc($items, $expected[$id])) {
                $problems[] = \sprintf('invariant 4: captain %d owns %d item(s) paid %d, inconsistent with the free starter hull and paid refits', $id, \count($items), array_sum($items));
            }
        }

        return $problems;
    }

    /** @return list<string> invariant 5 */
    private function sources(int $from, int $to): array
    {
        $problems = [];
        foreach ($this->db->iterateAssociative(
            "SELECT l.id, l.captain_id, l.account, l.asset, l.delta, l.counterparty, r.command
             FROM ledger_entry l JOIN action_receipt r ON r.id = l.receipt_id
             WHERE l.captain_id BETWEEN ? AND ? AND NOT (
                  (l.account = 'purse' AND l.delta > 0 AND l.counterparty = 'grant:start' AND r.command = 'create')
               OR (r.command IN ('deposit','withdraw') AND l.account = 'purse' AND l.counterparty = 'bank'
                   AND EXISTS (SELECT 1 FROM fleet_bank_entry b WHERE b.receipt_id = r.id AND b.counterparty = 'purse' AND b.delta = -l.delta))
               OR (r.command = 'refit' AND r.captain_id = l.captain_id AND l.account = 'purse' AND l.asset = 'silver' AND l.delta < 0
                   AND l.counterparty = COALESCE(CONCAT('shipyard:', JSON_VALUE(r.response, '$.settlementId')), ''))
               OR (r.command = 'repair' AND r.captain_id = l.captain_id AND l.account = 'purse' AND l.asset = 'silver' AND l.delta < 0
                   AND l.counterparty = 'sink:repair' AND -l.delta = COALESCE(JSON_VALUE(r.response, '$.total'), 0)
                   AND l.balance_after = COALESCE(JSON_VALUE(r.response, '$.purseMinor'), -1))
               OR (r.command = 'market_note' AND r.captain_id = l.captain_id AND l.account = 'purse' AND l.asset = 'silver'
                   AND ABS(l.delta) = JSON_VALUE(r.response, '$.priceMinor')
                   AND EXISTS (SELECT 1 FROM ledger_entry n JOIN action_receipt a ON a.id = n.receipt_id
                       WHERE n.captain_id = CAST(SUBSTRING(l.counterparty, 6) AS UNSIGNED)
                         AND l.counterparty = CONCAT('note:', n.captain_id) AND n.counterparty = CONCAT('note:', l.captain_id)
                         AND n.delta = -l.delta AND a.command = 'market_note'
                         AND JSON_VALUE(a.response, '$.offerId') = JSON_VALUE(r.response, '$.offerId')))
               OR (r.command = 'kraken_ammo' AND r.captain_id = l.captain_id AND l.account = 'hold' AND l.asset IN ('powder','shot')
                   AND l.counterparty = 'sink:kraken' AND l.delta = -1 AND JSON_VALUE(r.response, '$.pairs') = 1)
               OR (r.command = 'duel_ammo' AND r.captain_id = l.captain_id AND l.account = 'hold' AND l.asset IN ('powder','shot')
                   AND l.counterparty = 'sink:duel' AND l.delta = -1 AND JSON_VALUE(r.response, '$.pairs') = 1)
               OR (r.command = 'kraken_prize' AND r.captain_id = l.captain_id AND l.account = 'purse' AND l.asset = 'silver' AND l.delta > 0
                   AND l.counterparty = 'grant:kraken' AND l.delta = JSON_VALUE(r.response, '$.silverMinor') AND MOD(l.delta, 100) = 0)
               OR (r.command = 'toll' AND r.captain_id = l.captain_id AND l.delta < 0 AND l.counterparty = 'sink:toll'
                   AND ((l.account = 'purse' AND JSON_VALUE(r.response,'$.action') = 'pay' AND -l.delta = JSON_VALUE(r.response,'$.amountMinor'))
                     OR (l.account = 'hold' AND JSON_VALUE(r.response,'$.action') = 'cargo')))
               OR (r.command IN ('company', 'wages') AND r.captain_id = l.captain_id AND l.account = 'purse' AND l.asset = 'silver' AND l.delta < 0
                   AND l.counterparty = 'sink:company' AND -l.delta = JSON_VALUE(r.response, '$.total'))
               OR (r.command = 'calling' AND r.captain_id = l.captain_id AND l.account = 'purse' AND l.asset = 'silver' AND l.delta > 0
                   AND JSON_VALUE(r.response, '$.action') = 'finish' AND l.delta = JSON_VALUE(r.response, '$.total')
                   AND l.counterparty = COALESCE(CONCAT('patron:', JSON_VALUE(r.response, '$.patron')), ''))
               OR (r.command = 'signal' AND r.captain_id = l.captain_id AND l.account = 'purse' AND l.asset = 'silver' AND l.delta > 0
                   AND l.counterparty = COALESCE(CONCAT('signal:', JSON_VALUE(r.response, '$.action')), ''))
               OR (r.command = 'story' AND r.captain_id = l.captain_id AND l.counterparty = COALESCE(CONCAT('story:', JSON_VALUE(r.response, '$.encounter')), '')
                   AND ((l.account = 'purse' AND l.asset = 'silver' AND l.delta = JSON_VALUE(r.response, '$.silverMinor'))
                     OR (l.account = 'hold' AND l.delta = JSON_VALUE(r.response, CONCAT('$.\"good:', l.asset, '\"')))))
               OR (r.command = 'admin_stores' AND r.captain_id = l.captain_id AND l.counterparty = 'admin'
                   AND ((l.account = 'purse' AND l.asset = 'silver' AND l.delta <=> JSON_VALUE(r.response, '$.silverMinor'))
                     OR (l.account = 'hold' AND l.delta <=> JSON_VALUE(r.response, CONCAT('$.\"good:', l.asset, '\"')))))
               OR (r.command='fishing' AND r.captain_id=l.captain_id AND l.account='hold' AND l.asset IN (?)
                   AND l.asset=COALESCE(JSON_VALUE(r.response,'$.commodity'), 'fresh-fish')
                   AND l.counterparty='fishing' AND l.delta BETWEEN 2 AND 11 AND JSON_VALUE(r.response,'$.side')='haul' AND l.delta=JSON_VALUE(r.response,'$.units'))
               OR (r.command = 'transfer' AND l.account IN ('hold', 'entrepot') AND l.counterparty IN ('hold', 'entrepot') AND l.account <> l.counterparty)
               OR (r.command = 'outpost' AND r.captain_id = l.captain_id AND l.counterparty = COALESCE(CONCAT('outpost:', JSON_VALUE(r.response, '$.outpostId')), '')
                   AND ((l.account = 'purse' AND l.delta = JSON_VALUE(r.response, '$.total') AND l.delta >= JSON_VALUE(r.response, '$.minTotal'))
                     OR (l.account = 'hold' AND l.asset = JSON_VALUE(r.response, '$.commodity') AND -l.delta = JSON_VALUE(r.response, '$.units'))))
               OR (l.account IN ('purse', 'hold') AND l.counterparty LIKE 'market:%' AND r.command = 'market'))",
            [$from, $to, array_keys($this->catalog->fish())],
            [ParameterType::INTEGER, ParameterType::INTEGER, ArrayParameterType::STRING],
        ) as $r) {
            $problems[] = \sprintf('invariant 5: captain %d ledger row %d moves %s %s by %s via "%s" in a %s receipt', $r['captain_id'], $r['id'], $r['account'], $r['asset'], $r['delta'], $r['counterparty'], $r['command']);
        }

        foreach ($this->db->fetchFirstColumn(
            "SELECT r.id FROM action_receipt r LEFT JOIN ledger_entry l ON l.receipt_id = r.id
             WHERE r.captain_id BETWEEN ? AND ? AND r.command IN ('kraken_ammo', 'kraken_prize', 'duel_ammo', 'outpost')
             GROUP BY r.id, r.command HAVING COUNT(l.id) <> IF(r.command = 'kraken_prize', 1, 2)
               OR COUNT(DISTINCT l.asset) <> COUNT(l.id)", [$from, $to],
        ) as $id) {
            $problems[] = 'invariant 5: unbalanced receipt '.$id;
        }

        // Every value an administrator changed has exactly one line, and every line its value. The purse that the
        // receipt states is the one that the ledger had then, also when only the cargo changed. Captains who began
        // with nothing, before every captain had a starting purse, have no purse line until their silver moves.
        foreach ($this->db->iterateAssociative(
            "SELECT r.id, r.captain_id, r.response, COALESCE(JSON_ARRAYAGG(CONCAT(l.account, ':', l.asset, ':', l.delta)), '[]') AS entries,
                    (SELECT p.balance_after FROM ledger_entry p WHERE p.captain_id = r.captain_id AND p.account = 'purse' AND p.asset = 'silver' AND p.receipt_id <= r.id ORDER BY p.id DESC LIMIT 1) AS purse
             FROM action_receipt r LEFT JOIN ledger_entry l ON l.receipt_id = r.id
             WHERE r.captain_id BETWEEN ? AND ? AND r.command = 'admin_stores'
             GROUP BY r.id, r.captain_id, r.response", [$from, $to],
        ) as $r) {
            $receipt = json_decode((string) $r['response'], true, 32, \JSON_THROW_ON_ERROR);
            $receipt = \is_array($receipt) ? $receipt : [];
            $silver = $receipt['silverMinor'] ?? null;
            $stated = 0 === $silver ? [] : ['purse:silver:'.json_encode($silver)];
            foreach ($receipt as $field => $delta) {
                if (str_starts_with((string) $field, 'good:')) {
                    $stated[] = 'hold:'.substr((string) $field, 5).':'.json_encode($delta);
                }
            }
            $entries = array_filter((array) json_decode((string) $r['entries'], true, 4, \JSON_THROW_ON_ERROR));
            sort($stated);
            sort($entries);
            if ($stated !== $entries || ($receipt['purseMinor'] ?? null) !== (int) $r['purse']) {
                $problems[] = \sprintf('invariant 5: captain %d administrator change %d does not match its ledger lines', $r['captain_id'], $r['id']);
            }
        }

        // A story pays once, and all of them together no more than their budget (docs/stories.md#the-silver-budget).
        $budget = SharedData::json($this->sharedDataDir.'/captain/stories/rules.json')['budget'];
        foreach ($this->db->fetchFirstColumn(
            "SELECT r.captain_id FROM action_receipt r WHERE r.captain_id BETWEEN ? AND ? AND r.command = 'story'
             GROUP BY r.captain_id HAVING COUNT(*) <> COUNT(DISTINCT JSON_VALUE(r.response, '$.encounter'))
               OR SUM(GREATEST(0, JSON_VALUE(r.response, '$.silverMinor'))) > ?",
            [$from, $to, Json::int(Json::arr($budget)['silverMinor'])],
        ) as $id) {
            $problems[] = 'invariant 5: captain '.$id.' was paid for a story twice or beyond the budget';
        }

        // A paper is paid once per captain, and never above the cap (docs/commissions.md#the-silver).
        $cap = Json::int(Json::arr(SharedData::json($this->sharedDataDir.'/captain/callings/rules.json')['pay'])['capMinor']);
        foreach ($this->db->fetchFirstColumn(
            "SELECT r.captain_id FROM action_receipt r WHERE r.captain_id BETWEEN ? AND ? AND r.command = 'calling' AND JSON_VALUE(r.response, '$.action') = 'finish'
             GROUP BY r.captain_id HAVING COUNT(*) <> COUNT(DISTINCT JSON_VALUE(r.response, '$.offer')) OR MAX(CAST(JSON_VALUE(r.response, '$.total') AS UNSIGNED)) > ?",
            [$from, $to, $cap],
        ) as $id) {
            $problems[] = 'invariant 5: captain '.$id.' was paid for a commission twice or above the cap';
        }
        foreach ($this->db->fetchFirstColumn(
            "SELECT r.id FROM action_receipt r LEFT JOIN ledger_entry l ON l.receipt_id = r.id
             WHERE r.captain_id BETWEEN ? AND ? AND r.command = 'calling'
             GROUP BY r.id, r.response HAVING COUNT(l.id) <> IF(JSON_VALUE(r.response, '$.action') = 'finish', 1, 0)", [$from, $to],
        ) as $id) {
            $problems[] = 'invariant 5: commission order '.$id.' has too many or too few payments';
        }

        // Use the accepted quote, so later changes to the yard rate cannot invalidate old receipts.
        foreach ($this->db->iterateAssociative(
            "SELECT r.id, r.captain_id, r.response, COUNT(l.id) AS entries, SUM(l.delta) AS debit
             FROM action_receipt r LEFT JOIN ledger_entry l ON l.receipt_id = r.id
             WHERE r.captain_id BETWEEN ? AND ? AND r.command = 'repair'
             GROUP BY r.id, r.captain_id, r.response",
            [$from, $to],
        ) as $r) {
            $receipt = json_decode((string) $r['response'], true, 32, \JSON_THROW_ON_ERROR);
            $before = $receipt['hullBefore'] ?? null;
            $units = $receipt['units'] ?? null;
            $rate = $receipt['pricePerPointMinor'] ?? null;
            if (1 !== (int) $r['entries'] || !\is_int($units) || $units < 1 || !\is_int($rate) || $rate < 1
                || !\is_int($before) || $before < 1 || $before + $units !== ($receipt['hullAfter'] ?? null)
                || $units * $rate !== ($receipt['total'] ?? null) || $units * $rate !== -(int) $r['debit']
                || !\is_string($receipt['hullId'] ?? null) || null === $this->catalog->hull($receipt['hullId'])) {
                $problems[] = \sprintf('invariant 5: captain %d repair %d does not balance', $r['captain_id'], $r['id']);
            }
        }

        foreach ($this->db->iterateAssociative(
            "SELECT r.id, r.captain_id, r.response, COUNT(l.id) AS entries, SUM(l.delta) AS reward
             FROM action_receipt r LEFT JOIN ledger_entry l ON l.receipt_id = r.id
             WHERE r.captain_id BETWEEN ? AND ? AND r.command = 'signal'
             GROUP BY r.id, r.captain_id, r.response",
            [$from, $to],
        ) as $r) {
            $receipt = json_decode((string) $r['response'], true, 32, \JSON_THROW_ON_ERROR);
            $amount = $receipt['silverMinor'] ?? null;
            if (!\is_int($amount) || $amount < 0 || !\in_array($receipt['action'] ?? null, ['warn', 'menace', 'report', 'inform'], true)
                || (int) ($amount > 0) !== (int) $r['entries'] || $amount !== (int) $r['reward']) {
                $problems[] = \sprintf('invariant 5: captain %d faction signal %d has a mismatched reward', $r['captain_id'], $r['id']);
            }
        }

        foreach ($this->db->iterateAssociative(
            "SELECT r.id, r.captain_id, r.response, COUNT(l.id) AS entries, SUM(l.delta) AS net,
                    SUM(IF(l.account = 'hold' AND l.asset = JSON_VALUE(r.response, '$.commodity'), l.delta, 0)) AS held,
                    SUM(IF(l.account = 'entrepot' AND l.asset = JSON_VALUE(r.response, '$.commodity'), l.delta, 0)) AS stored
             FROM action_receipt r LEFT JOIN ledger_entry l ON l.receipt_id = r.id
             WHERE r.captain_id BETWEEN ? AND ? AND r.command = 'transfer'
             GROUP BY r.id, r.captain_id, r.response",
            [$from, $to],
        ) as $r) {
            $m = json_decode((string) $r['response'], true, 32, \JSON_THROW_ON_ERROR);
            $m = \is_array($m) ? $m : [];
            $units = \is_int($m['units'] ?? null) ? $m['units'] : 0;
            $delta = match ($m['side'] ?? null) {
                'store' => -$units, 'withdraw' => $units, default => 0,
            };
            if (0 === $delta || $units < 1 || 2 !== (int) $r['entries'] || 0 !== (int) $r['net'] || $delta !== (int) $r['held'] || -$delta !== (int) $r['stored']) {
                $problems[] = \sprintf('invariant 5: captain %d transfer %d does not balance', $r['captain_id'], $r['id']);
            }
        }

        return $problems;
    }

    /**
     * Town crises (docs/town-crises.md#what-it-can-pay): the shared count holds at least every fleet's
     * part, the outcome fits the goal, and a part holds at least the sales whose receipts name the
     * crisis. Deleted accounts and captains take their parts and receipts along, so none is exact.
     *
     * @return list<string>
     */
    public function crises(): array
    {
        $problems = [];
        foreach ($this->db->fetchFirstColumn(
            'SELECT c.cycle FROM town_crisis c LEFT JOIN town_crisis_help h ON h.cycle = c.cycle GROUP BY c.cycle
             HAVING COALESCE(SUM(h.units), 0) > MAX(c.delivered) OR COUNT(h.user_id) > MAX(c.fleets)
               OR (MAX(c.met_tick) IS NOT NULL) <> (MAX(c.delivered) >= MAX(c.goal))',
        ) as $cycle) {
            $problems[] = 'invariant 8: crisis '.$cycle.' does not add up';
        }
        foreach ($this->db->fetchAllAssociative(
            "SELECT s.user_id, s.cycle FROM (
               SELECT c.user_id, JSON_VALUE(r.response, '$.crisis') AS cycle, SUM(JSON_VALUE(r.response, '$.units')) AS units
               FROM action_receipt r JOIN captain c ON c.id = r.captain_id
               JOIN town_crisis t ON t.cycle = JSON_VALUE(r.response, '$.crisis') AND r.id > t.after_receipt
               WHERE r.command = 'market' AND JSON_VALUE(r.response, '$.crisis') IS NOT NULL GROUP BY 1, 2
             ) s LEFT JOIN town_crisis_help h ON h.cycle = s.cycle AND h.user_id = s.user_id
             WHERE COALESCE(h.units, 0) < s.units",
        ) as $r) {
            $problems[] = \sprintf('invariant 8: account %d sold more to crisis %d than its part says', $r['user_id'], $r['cycle']);
        }

        return $problems;
    }

    /** @return list<string> every problem, walking all captains in batches */
    public function checkAll(int $batch = self::BATCH): array
    {
        $problems = $this->crises();
        foreach ($this->batches($batch) as [$from, $to]) {
            array_push($problems, ...$this->check($from, $to));
        }

        return $problems;
    }
}
