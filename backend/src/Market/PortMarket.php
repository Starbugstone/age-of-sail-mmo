<?php

declare(strict_types=1);

namespace App\Market;

use App\Audit\AuditLog;
use App\Audit\AuditType;
use App\Entity\User;
use App\Movement\Shipping;
use Doctrine\DBAL\ArrayParameterType;
use Doctrine\DBAL\Connection;
use Doctrine\DBAL\ParameterType;
use Psr\Clock\ClockInterface;

/**
 * @phpstan-import-type Line from MarketRules
 * @phpstan-import-type PublicQuote from MarketRules
 *
 * @phpstan-type Listing array{line:Line,stock:int,basis:int,revision:int,flow:int,tick:int}
 */
final class PortMarket
{
    public function __construct(private readonly Connection $db, private readonly MarketRules $rules, private readonly Shipping $shipping, private readonly ClockInterface $clock, private readonly AuditLog $audit)
    {
    }

    /**
     * Project a stock row (or an untouched line, `$row` empty) to this tick. Recovery crosses any
     * regional event boundary at the line in force on each side (MarketRules::advance).
     *
     * @param Line                $default the line in force at this tick
     * @param array<string,mixed> $row
     *
     * @return Listing
     */
    private function project(string $port, int $rank, string $key, array $default, array $row, int $tick, int $flow): array
    {
        $policy = static fn (array $line): array => [
            'target' => (int) ($row['reserve_units'] ?? $line['target']),
            'value' => (int) ($row['base_minor'] ?? $line['value']),
            'flow' => (int) ($row['recovery_units'] ?? $line['flow']),
            'swing' => $line['swing'],
        ];
        $line = $policy($default);
        $units = [] === $row
            ? $this->rules->rest($port, $rank, $key, $tick)
            : $this->rules->advance($port, $rank, $key, (int) $row['units'] - (int) ($row['merchant_flow'] ?? 0), (int) ($row['tick'] ?? $tick), $tick, $policy);
        $stock = max(0, min(2 * $line['target'], $units + $flow));

        // The price basis is the live stock without this half-hour's merchant lots (MarketRules::quote).
        return ['line' => $line, 'stock' => $stock, 'basis' => $stock - $flow, 'revision' => (int) ($row['revision'] ?? 0), 'tick' => $tick, 'flow' => $flow];
    }

    /** @return array<string,Listing> */
    public function listings(string $port, int $rank): array
    {
        $now = $this->clock->now();
        $tick = $this->rules->tick($now->getTimestamp());
        $flow = $this->shipping->flow($port, $this->rules->tickStartMs($tick), (int) $now->format('Uv'));
        $rows = array_column($this->db->fetchAllAssociative('SELECT * FROM port_stock WHERE settlement_id=?', [$port]), null, 'commodity_id');
        $list = [];
        foreach ($this->rules->lines($port, $rank, $tick) as $key => $default) {
            $list[$key] = $this->project($port, $rank, $key, $default, $rows[$key] ?? [], $tick, $flow[$key] ?? 0);
        }

        return $list;
    }

    /**
     * One market tick and one cut-off for merchant calls across the selected ports.
     *
     * @param array<string,int> $ranks Listed ports in request order, with their rank
     *
     * @return array<string,Listing>
     */
    public function product(string $commodity, array $ranks): array
    {
        if (!$ranks) {
            return [];
        }
        $now = $this->clock->now();
        $tick = $this->rules->tick($now->getTimestamp());
        $ports = array_keys($ranks);
        $flows = $this->shipping->flows($ports, $this->rules->tickStartMs($tick), (int) $now->format('Uv'));
        $rows = array_column($this->db->fetchAllAssociative(
            'SELECT * FROM port_stock WHERE commodity_id = ? AND settlement_id IN (?)',
            [$commodity, $ports], [ParameterType::STRING, ArrayParameterType::STRING]
        ), null, 'settlement_id');
        $list = [];
        foreach ($ranks as $id => $rank) {
            $default = $this->rules->lines($id, $rank, $tick)[$commodity] ?? throw new \LogicException('Not listed: '.$commodity);
            $list[$id] = $this->project($id, $rank, $commodity, $default, $rows[$id] ?? [], $tick, $flows[$id][$commodity] ?? 0);
        }

        return $list;
    }

    /**
     * Every listed line on the map at the current tick, priced as the boards post it. One read of
     * the stock table: only rows a trade or an admin has touched exist, the rest sit at their
     * defaults. Merchant lots are left out, so a line reports its pricing basis, not its stalls.
     *
     * @param list<array{id:string,rank:int}> $ports
     *
     * @return \Generator<int,array{port:string,commodity:string,line:Line,basis:int}>
     */
    public function survey(array $ports): \Generator
    {
        $tick = $this->rules->tick($this->clock->now()->getTimestamp());
        $rows = [];
        foreach ($this->db->iterateAssociative('SELECT settlement_id, commodity_id, units, tick, merchant_flow, reserve_units, base_minor, recovery_units FROM port_stock') as $row) {
            $rows[(string) $row['settlement_id']][(string) $row['commodity_id']] = $row;
        }
        foreach ($ports as $port) {
            foreach ($this->rules->lines($port['id'], $port['rank'], $tick) as $key => $default) {
                $listing = $this->project($port['id'], $port['rank'], $key, $default, $rows[$port['id']][$key] ?? [], $tick, 0);
                yield ['port' => $port['id'], 'commodity' => $key, 'line' => $listing['line'], 'basis' => $listing['basis']];
            }
        }
    }

    /**
     * The public buy and sell price of every listed line on the map, or of one good, at this tick,
     * next to the price the same line posts calm and untouched (no regional event, no trade), so a
     * regional event moves the recorded price like any other change. One read of the stock table.
     * Merchant lots are left out: they either leave the price or become stock (decisions.md,
     * 2026-12-15).
     *
     * @param list<array{id:string,rank:int}> $ports
     *
     * @return \Generator<int,array{port:string,commodity:string,quote:PublicQuote,default:PublicQuote}>
     */
    public function publicQuotes(array $ports, ?string $commodity = null): \Generator
    {
        $tick = $this->rules->tick($this->clock->now()->getTimestamp());
        $rows = [];
        $sql = 'SELECT * FROM port_stock'.(null === $commodity ? '' : ' WHERE commodity_id = ?');
        foreach ($this->db->iterateAssociative($sql, null === $commodity ? [] : [$commodity]) as $row) {
            $rows[(string) $row['settlement_id']][(string) $row['commodity_id']] = $row;
        }
        foreach ($ports as $port) {
            $lines = $this->rules->lines($port['id'], $port['rank'], $tick);
            $calm = $this->rules->calmLines($port['id'], $port['rank']);
            foreach (null === $commodity ? $lines : array_intersect_key($lines, [$commodity => true]) as $key => $default) {
                $listing = $this->project($port['id'], $port['rank'], $key, $default, $rows[$port['id']][$key] ?? [], $tick, 0);
                yield [
                    'port' => $port['id'], 'commodity' => $key,
                    'quote' => $this->rules->publicQuote($listing['line'], $listing['stock']),
                    'default' => $this->rules->publicQuote($calm[$key], $calm[$key]['target']),
                ];
            }
        }
    }

    /**
     * Lock one line's stock row for an order or an admin edit, creating it at the untouched
     * line's stock first.
     *
     * @return Listing
     */
    public function lock(string $port, int $rank, string $key): array
    {
        $now = $this->clock->now();
        $tick = $this->rules->tick($now->getTimestamp());
        $default = $this->rules->lines($port, $rank, $tick)[$key] ?? throw new \DomainException('Unknown commodity.');
        $this->db->executeStatement('INSERT INTO port_stock (settlement_id,commodity_id,units,tick) VALUES (?,?,?,?) ON DUPLICATE KEY UPDATE units=units', [$port, $key, $this->rules->rest($port, $rank, $key, $tick), $tick]);
        $row = $this->db->fetchAssociative('SELECT * FROM port_stock WHERE settlement_id=? AND commodity_id=? FOR UPDATE', [$port, $key]);
        if (false === $row) {
            throw new \LogicException('Missing stock.');
        }
        $flow = $this->shipping->flow($port, $this->rules->tickStartMs($tick), (int) $now->format('Uv'));

        return $this->project($port, $rank, $key, $default, $row, $tick, $flow[$key] ?? 0);
    }

    /** @param array{id:string,rank:int} $port */
    public function adjust(User $admin, array $port, string $key, int $revision, int $seen, int $stock, int $target, int $price, int $recovery, bool $reset): void
    {
        [$id, $rank] = [$port['id'], $port['rank']];
        if (!isset($this->rules->lines($id, $rank, $this->rules->tick($this->clock->now()->getTimestamp()))[$key])) {
            throw new \DomainException('Unknown commodity.');
        }
        if (!$reset && ($target < 1 || $target > 10000 || $stock < 0 || $stock > 2 * $target || $price < 10 || $price > 100000 || $recovery < 0 || $recovery > $target)) {
            throw new \DomainException('Check the figures. Stock cannot exceed twice the reserve and recovery cannot exceed the reserve.');
        }
        $this->db->transactional(function () use ($admin, $id, $rank, $key, $revision, $seen, $stock, $target, $price, $recovery, $reset) {
            $old = $this->lock($id, $rank, $key);
            // A reset returns the line to an untouched one: its calm target advanced through any event.
            $rest = $this->rules->rest($id, $rank, $key, $old['tick']);
            if ($revision !== $old['revision'] || $seen !== $old['stock']) {
                throw new \DomainException('This market changed. Review the current stock and try again.');
            }
            $values = [
                'revision' => $revision + 1, 'units' => $reset ? $rest : $stock, 'tick' => $old['tick'],
                // price_stock is no longer read; it keeps the live basis so a rolled-back release resumes from it.
                'price_stock' => $reset ? $rest : $stock - $old['flow'], 'merchant_flow' => $reset ? 0 : $old['flow'], 'reserve_units' => $reset ? null : $target,
                'base_minor' => $reset ? null : $price, 'recovery_units' => $reset ? null : $recovery,
            ];
            $this->db->update('port_stock', $values, ['settlement_id' => $id, 'commodity_id' => $key]);
            $this->audit->recordNow(AuditType::ADMIN_MARKET, $admin, null, [
                'port' => $id, 'commodity' => $key, 'action' => $reset ? 'reset' : 'set',
                'previousStock' => $seen, 'previousPolicy' => json_encode($old['line'], \JSON_THROW_ON_ERROR),
                'stock' => $values['units'], 'reserve' => $values['reserve_units'], 'baseMinor' => $values['base_minor'], 'recovery' => $values['recovery_units'], 'revision' => $revision + 1,
            ]);
        });
    }
}
