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
 * @phpstan-import-type Stream from MerchantSupply
 * @phpstan-import-type PublicQuote from MarketRules
 *
 * @phpstan-type Listing array{line:Line,stock:int,revision:int,merchant:int,tick:int}
 */
final class PortMarket
{
    public function __construct(private readonly Connection $db, private readonly MarketRules $rules, private readonly Shipping $shipping, private readonly ClockInterface $clock, private readonly AuditLog $audit)
    {
    }

    /**
     * The line's stock at `nowMs`: the stored balance (stock less the merchant units it held when
     * written) recovered by whole ticks toward the target, plus the merchant units now, clamped to
     * the stalls' capacity. Pure: reads never write, and writing the projection changes nothing a
     * later read sees (recovery by whole ticks composes; MerchantSupply depends only on time).
     *
     * @param Line                $default
     * @param array<string,mixed> $row     empty for a line no trade or admin has touched
     * @param iterable<Stream>    $streams the trading calls of this good at this port
     *
     * @return Listing
     */
    private function project(array $default, array $row, int $nowMs, iterable $streams): array
    {
        $line = [
            'target' => (int) ($row['reserve_units'] ?? $default['target']),
            'value' => (int) ($row['base_minor'] ?? $default['value']),
            'flow' => (int) ($row['recovery_units'] ?? $default['flow']),
            'swing' => $default['swing'],
        ];
        $tick = $this->rules->tick(intdiv($nowMs, 1000));
        $merchant = $this->rules->merchant($line, $streams, $nowMs);
        $balance = (int) ($row['units'] ?? $line['target']) - (int) ($row['merchant_flow'] ?? 0);
        $units = $this->rules->recover($line, $balance, $tick - (int) ($row['tick'] ?? $tick));

        return ['line' => $line, 'stock' => max(0, min(2 * $line['target'], $units + $merchant)), 'revision' => (int) ($row['revision'] ?? 0), 'tick' => $tick, 'merchant' => $merchant];
    }

    private function nowMs(): int
    {
        return (int) $this->clock->now()->format('Uv');
    }

    /** @return array<string,Listing> */
    public function listings(string $port, int $rank): array
    {
        $now = $this->nowMs();
        $streams = $this->shipping->streams([$port], $now - $this->rules->merchantWindowMs())[$port] ?? [];
        $rows = array_column($this->db->fetchAllAssociative('SELECT * FROM port_stock WHERE settlement_id=?', [$port]), null, 'commodity_id');
        $list = [];
        foreach ($this->rules->lines($port, $rank) as $key => $default) {
            $list[$key] = $this->project($default, $rows[$key] ?? [], $now, $streams[$key] ?? []);
        }

        return $list;
    }

    /**
     * One clock reading for every selected port.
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
        $now = $this->nowMs();
        $ports = array_keys($defaults);
        $streams = $this->shipping->streams($ports, $now - $this->rules->merchantWindowMs());
        $rows = array_column($this->db->fetchAllAssociative(
            'SELECT * FROM port_stock WHERE commodity_id = ? AND settlement_id IN (?)',
            [$commodity, $ports], [ParameterType::STRING, ArrayParameterType::STRING]
        ), null, 'settlement_id');
        $list = [];
        foreach ($defaults as $id => $default) {
            $list[$id] = $this->project($default, $rows[$id] ?? [], $now, $streams[$id][$commodity] ?? []);
        }

        return $list;
    }

    /**
     * Every listed line on the map now, priced as the boards post it. One read of the stock table
     * (only rows a trade or an admin has touched exist; the rest start from their defaults) and
     * one pass over the whole timetable for the merchant calls.
     *
     * @param list<array{id:string,rank:int}> $ports
     *
     * @return \Generator<int,array{port:string,commodity:string,line:Line,basis:int}>
     */
    public function survey(array $ports): \Generator
    {
        $now = $this->nowMs();
        $streams = $this->shipping->streams(null, $now - $this->rules->merchantWindowMs());
        $rows = [];
        foreach ($this->db->iterateAssociative('SELECT settlement_id, commodity_id, units, tick, merchant_flow, reserve_units, base_minor, recovery_units FROM port_stock') as $row) {
            $rows[(string) $row['settlement_id']][(string) $row['commodity_id']] = $row;
        }
        foreach ($ports as $port) {
            foreach ($this->rules->lines($port['id'], $port['rank']) as $key => $default) {
                $listing = $this->project($default, $rows[$port['id']][$key] ?? [], $now, $streams[$port['id']][$key] ?? []);
                yield ['port' => $port['id'], 'commodity' => $key, 'line' => $listing['line'], 'basis' => $listing['stock']];
            }
        }
    }

    /**
     * The public buy and sell price of every listed line on the map, or of one good, now, next to the
     * price the same line posts at rest (untouched, at its target, with no merchant calls). One read
     * of the stock table and one pass over the timetable: merchant units are stock, so the price is
     * the one boards post (docs/economy.md#merchant-supply).
     *
     * @param list<array{id:string,rank:int}> $ports
     *
     * @return \Generator<int,array{port:string,commodity:string,quote:PublicQuote,default:PublicQuote}>
     */
    public function publicQuotes(array $ports, ?string $commodity = null): \Generator
    {
        $now = $this->nowMs();
        // One port reads only its own routes; more read the whole timetable once.
        $streams = $this->shipping->streams(\count($ports) <= 1 ? array_column($ports, 'id') : null, $now - $this->rules->merchantWindowMs());
        $rows = [];
        $sql = 'SELECT * FROM port_stock'.(null === $commodity ? '' : ' WHERE commodity_id = ?');
        foreach ($this->db->iterateAssociative($sql, null === $commodity ? [] : [$commodity]) as $row) {
            $rows[(string) $row['settlement_id']][(string) $row['commodity_id']] = $row;
        }
        foreach ($ports as $port) {
            $lines = $this->rules->lines($port['id'], $port['rank']);
            foreach (null === $commodity ? $lines : array_intersect_key($lines, [$commodity => true]) as $key => $default) {
                $listing = $this->project($default, $rows[$port['id']][$key] ?? [], $now, $streams[$port['id']][$key] ?? []);
                yield [
                    'port' => $port['id'], 'commodity' => $key,
                    'quote' => $this->rules->publicQuote($listing['line'], $listing['stock']),
                    'default' => $this->rules->publicQuote($default, $default['target']),
                ];
            }
        }
    }

    /** @param Line $default
     * @return Listing
     */
    public function lock(string $port, string $key, array $default): array
    {
        [$row, $now, $streams] = $this->lockRow($port, $key, $default);

        return $this->project($default, $row, $now, $streams);
    }

    /**
     * Lock one stock row, creating it at the default if no trade has touched the line yet.
     *
     * @param Line $default
     *
     * @return array{0:array<string,mixed>,1:int,2:list<Stream>}
     */
    private function lockRow(string $port, string $key, array $default): array
    {
        $this->db->executeStatement('INSERT INTO port_stock (settlement_id,commodity_id,units,tick) VALUES (?,?,?,0) ON DUPLICATE KEY UPDATE units=units', [$port, $key, $default['target']]);
        $row = $this->db->fetchAssociative('SELECT * FROM port_stock WHERE settlement_id=? AND commodity_id=? FOR UPDATE', [$port, $key]);
        if (false === $row) {
            throw new \LogicException('Missing stock.');
        }
        $now = $this->nowMs();

        return [$row, $now, $this->shipping->streams([$port], $now - $this->rules->merchantWindowMs())[$port][$key] ?? []];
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
            [$row, $now, $streams] = $this->lockRow($id, $key, $default);
            $old = $this->project($default, $row, $now, $streams);
            if ($revision !== $old['revision'] || $seen !== $old['stock']) {
                throw new \DomainException('This market changed. Review the current stock and try again.');
            }
            // The stock the admin sets includes the merchant units of this moment, sized for the new
            // reserve, so the next read shows exactly that stock. A reset starts from the default
            // reserve and adds the merchant units like an untouched line.
            $merchant = $reset ? 0 : $this->rules->merchant(['target' => $target, 'value' => $price, 'flow' => $recovery, 'swing' => $default['swing']], $streams, $now);
            $values = [
                'revision' => $revision + 1, 'units' => $reset ? $default['target'] : $stock, 'tick' => $old['tick'],
                // price_stock is no longer read; it keeps the live stock so a rolled-back release resumes from it.
                'price_stock' => $reset ? $default['target'] : $stock, 'merchant_flow' => $merchant, 'reserve_units' => $reset ? null : $target,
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
