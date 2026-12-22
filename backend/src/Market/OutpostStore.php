<?php

declare(strict_types=1);

namespace App\Market;

use Doctrine\DBAL\ArrayParameterType;
use Doctrine\DBAL\Connection;

/**
 * Stock of the outposts captains have supplied, and what each fleet saw there. Every read is a
 * primary-key lookup; consumption is computed from the row's tick, so nothing runs in between.
 *
 * @phpstan-import-type Outpost from OutpostRules
 *
 * @phpstan-type Sighting array{observedAt:int,stock:array<string,int>}
 */
final class OutpostStore
{
    public function __construct(private readonly Connection $db, public readonly OutpostRules $rules, private readonly MarketRules $market)
    {
    }

    /**
     * @param Outpost $outpost
     *
     * @return array<string,int> units of every good the outpost buys, in store order
     */
    public function stocks(array $outpost, int $nowMs): array
    {
        $rows = $this->db->fetchAllAssociativeIndexed('SELECT commodity_id, units, tick FROM outpost_stock WHERE outpost_id = ?', [$outpost['id']]);

        return $this->project($outpost, $rows, $nowMs);
    }

    /**
     * Locks one good's store for a sale. A first sale inserts the unsupplied level, which is what
     * an absent row means, so two captains racing to it start from the same figure.
     *
     * @param Outpost        $outpost
     * @param \Closure():int $nowMs   read after the wait for the lock
     */
    public function lock(array $outpost, string $good, \Closure $nowMs): int
    {
        $line = $this->rules->lines($outpost)[$good];
        $this->db->executeStatement(
            'INSERT INTO outpost_stock (outpost_id, commodity_id, units, tick) VALUES (?, ?, ?, ?) ON DUPLICATE KEY UPDATE units = units',
            [$outpost['id'], $good, $this->rules->lean($outpost, $good, $line), $this->market->tick(intdiv($nowMs(), 1000))],
        );
        $rows = $this->db->fetchAllAssociativeIndexed('SELECT commodity_id, units, tick FROM outpost_stock WHERE outpost_id = ? AND commodity_id = ? FOR UPDATE', [$outpost['id'], $good]);

        return $this->project($outpost, $rows, $nowMs())[$good];
    }

    public function save(string $outpost, string $good, int $units, int $nowMs): void
    {
        $this->db->update('outpost_stock', ['units' => $units, 'tick' => $this->market->tick(intdiv($nowMs, 1000))], ['outpost_id' => $outpost, 'commodity_id' => $good]);
    }

    /**
     * @param Outpost                               $outpost
     * @param array<int|string,array<string,mixed>> $rows
     *
     * @return array<string,int>
     */
    private function project(array $outpost, array $rows, int $nowMs): array
    {
        $tick = $this->market->tick(intdiv($nowMs, 1000));
        $stock = [];
        foreach ($this->rules->lines($outpost) as $good => $line) {
            $lean = $this->rules->lean($outpost, $good, $line);
            $row = $rows[$good] ?? null;
            // A release can shrink a store below what an old row holds.
            $stock[$good] = null === $row ? $lean : $this->rules->eaten($line, min(2 * $line['target'], (int) $row['units']), $lean, (int) $row['tick'], $tick);
        }

        return $stock;
    }

    /**
     * Writes down the stores as the fleet sees them now.
     *
     * @param Outpost $outpost
     *
     * @return int affected rows as MarketBook::observe reports them: 1 new, 2 replaced, 0 already current
     */
    public function observe(?int $account, array $outpost, int $nowMs): int
    {
        // A guest's own page keeps its visits, as it keeps the rest of its economy.
        if (null === $account) {
            return 0;
        }

        return (int) $this->db->executeStatement(
            'INSERT INTO outpost_sighting (account_id, outpost_id, observed_at, stock) VALUES (?, ?, ?, ?)
             ON DUPLICATE KEY UPDATE stock = IF(VALUES(observed_at) >= observed_at, VALUES(stock), stock), observed_at = GREATEST(observed_at, VALUES(observed_at))',
            [$account, $outpost['id'], $nowMs, json_encode($this->stocks($outpost, $nowMs), \JSON_THROW_ON_ERROR)],
        );
    }

    /** @return array<string,Sighting> places since removed from the data are left out */
    public function sightings(int $account): array
    {
        $seen = [];
        foreach ($this->db->fetchAllAssociative(
            'SELECT outpost_id, observed_at, stock FROM outpost_sighting WHERE account_id = ? AND outpost_id IN (?)',
            [$account, array_keys($this->rules->all())], [\Doctrine\DBAL\ParameterType::INTEGER, ArrayParameterType::STRING],
        ) as $row) {
            /** @var array<string,int> $stock */
            $stock = json_decode((string) $row['stock'], true, 4, \JSON_THROW_ON_ERROR);
            $seen[(string) $row['outpost_id']] = ['observedAt' => (int) $row['observed_at'], 'stock' => $stock];
        }

        return $seen;
    }
}
