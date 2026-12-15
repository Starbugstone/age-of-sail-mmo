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

    /** @param Line $default
     * @param array<string,mixed> $row
     *
     * @return Listing
     */
    private function project(array $default, array $row, int $tick, int $flow): array
    {
        $line = [
            'target' => (int) ($row['reserve_units'] ?? $default['target']),
            'value' => (int) ($row['base_minor'] ?? $default['value']),
            'flow' => (int) ($row['recovery_units'] ?? $default['flow']),
            'swing' => $default['swing'],
        ];
        $balance = (int) ($row['units'] ?? $line['target']) - (int) ($row['merchant_flow'] ?? 0);
        $units = $this->rules->recover($line, $balance, $tick - (int) ($row['tick'] ?? $tick));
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
        foreach ($this->rules->lines($port, $rank) as $key => $default) {
            $list[$key] = $this->project($default, $rows[$key] ?? [], $tick, $flow[$key] ?? 0);
        }

        return $list;
    }

    /**
     * One market tick and one cut-off for merchant calls across the selected ports.
     *
     * @param array<string,Line> $defaults Listed ports in request order
     *
     * @return array<string,Listing>
     */
    public function product(string $commodity, array $defaults): array
    {
        if (!$defaults) {
            return [];
        }
        $now = $this->clock->now();
        $tick = $this->rules->tick($now->getTimestamp());
        $ports = array_keys($defaults);
        $flows = $this->shipping->flows($ports, $this->rules->tickStartMs($tick), (int) $now->format('Uv'));
        $rows = array_column($this->db->fetchAllAssociative(
            'SELECT * FROM port_stock WHERE commodity_id = ? AND settlement_id IN (?)',
            [$commodity, $ports], [ParameterType::STRING, ArrayParameterType::STRING]
        ), null, 'settlement_id');
        $list = [];
        foreach ($defaults as $id => $default) {
            $list[$id] = $this->project($default, $rows[$id] ?? [], $tick, $flows[$id][$commodity] ?? 0);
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
            foreach ($this->rules->lines($port['id'], $port['rank']) as $key => $default) {
                $row = $rows[$port['id']][$key] ?? [];
                $listing = [] === $row ? ['line' => $default, 'basis' => $default['target']] : $this->project($default, $row, $tick, 0);
                yield ['port' => $port['id'], 'commodity' => $key, 'line' => $listing['line'], 'basis' => $listing['basis']];
            }
        }
    }

    /**
     * The public buy and sell price of every listed line on the map, or of one good, at this tick,
     * next to the price the same line posts untouched. One read of the stock table. Merchant lots
     * are left out: they either leave the price or become stock (decisions.md, 2026-12-15).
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
            $lines = $this->rules->lines($port['id'], $port['rank']);
            foreach (null === $commodity ? $lines : array_intersect_key($lines, [$commodity => true]) as $key => $default) {
                $plain = $this->project($default, [], $tick, 0);
                $listing = isset($rows[$port['id']][$key]) ? $this->project($default, $rows[$port['id']][$key], $tick, 0) : $plain;
                yield [
                    'port' => $port['id'], 'commodity' => $key,
                    'quote' => $this->rules->publicQuote($listing['line'], $listing['stock']),
                    'default' => $this->rules->publicQuote($plain['line'], $plain['stock']),
                ];
            }
        }
    }

    /** @param Line $default
     * @return Listing
     */
    public function lock(string $port, string $key, array $default): array
    {
        $this->db->executeStatement('INSERT INTO port_stock (settlement_id,commodity_id,units,tick) VALUES (?,?,?,0) ON DUPLICATE KEY UPDATE units=units', [$port, $key, $default['target']]);
        $row = $this->db->fetchAssociative('SELECT * FROM port_stock WHERE settlement_id=? AND commodity_id=? FOR UPDATE', [$port, $key]);
        if (false === $row) {
            throw new \LogicException('Missing stock.');
        }
        $now = $this->clock->now();
        $tick = $this->rules->tick($now->getTimestamp());
        $flow = $this->shipping->flow($port, $this->rules->tickStartMs($tick), (int) $now->format('Uv'));

        return $this->project($default, $row, $tick, $flow[$key] ?? 0);
    }

    /** @param array{id:string,rank:int} $port */
    public function adjust(User $admin, array $port, string $key, int $revision, int $seen, int $stock, int $target, int $price, int $recovery, bool $reset): void
    {
        $id = $port['id'];
        $default = $this->rules->lines($id, $port['rank'])[$key] ?? throw new \DomainException('Unknown commodity.');
        if (!$reset && ($target < 1 || $target > 10000 || $stock < 0 || $stock > 2 * $target || $price < 10 || $price > 100000 || $recovery < 0 || $recovery > $target)) {
            throw new \DomainException('Check the figures. Stock cannot exceed twice the reserve and recovery cannot exceed the reserve.');
        }
        $this->db->transactional(function () use ($admin, $id, $key, $default, $revision, $seen, $stock, $target, $price, $recovery, $reset) {
            $old = $this->lock($id, $key, $default);
            if ($revision !== $old['revision'] || $seen !== $old['stock']) {
                throw new \DomainException('This market changed. Review the current stock and try again.');
            }
            $values = [
                'revision' => $revision + 1, 'units' => $reset ? $default['target'] : $stock, 'tick' => $old['tick'],
                // price_stock is no longer read; it keeps the live basis so a rolled-back release resumes from it.
                'price_stock' => $reset ? $default['target'] : $stock - $old['flow'], 'merchant_flow' => $reset ? 0 : $old['flow'], 'reserve_units' => $reset ? null : $target,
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
