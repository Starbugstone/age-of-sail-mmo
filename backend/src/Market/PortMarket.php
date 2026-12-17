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
     * written) recovered toward the line in force on each half hour, crossing any regional event
     * boundary exactly (MarketRules::advance), plus the merchant units now, clamped to the stalls'
     * capacity. An untouched line (`$row` empty) starts from MarketRules::rest(). Pure: reads never
     * write, and writing the projection changes nothing a later read sees (recovery by whole ticks
     * composes; MerchantSupply depends only on time and the line in force).
     *
     * @param Line                $default the line in force now
     * @param array<string,mixed> $row     empty for a line no trade or admin has touched
     * @param iterable<Stream>    $streams the trading calls of this good at this port
     *
     * @return Listing
     */
    private function project(string $port, int $rank, string $key, array $default, array $row, int $nowMs, iterable $streams): array
    {
        $policy = static fn (array $line): array => [
            'target' => (int) ($row['reserve_units'] ?? $line['target']),
            'value' => (int) ($row['base_minor'] ?? $line['value']),
            'flow' => (int) ($row['recovery_units'] ?? $line['flow']),
            'swing' => $line['swing'],
        ];
        $line = $policy($default);
        $tick = $this->rules->tick(intdiv($nowMs, 1000));
        // Attach explanations at projection time. Future arrivals must use this same historical clock.
        $cause = $this->rules->events()->cause($port, $key, $tick);
        if (null !== $cause && !isset($row['reserve_units'], $row['base_minor'])) {
            $line['cause'] = $cause;
        }
        $merchant = $this->rules->merchant($line, $streams, $nowMs);
        $units = [] === $row
            ? $this->rules->rest($port, $rank, $key, $tick)
            : $this->rules->advance($port, $rank, $key, (int) $row['units'] - (int) ($row['merchant_flow'] ?? 0), (int) ($row['tick'] ?? $tick), $tick, $policy);

        return ['line' => $line, 'stock' => max(0, min(2 * $line['target'], $units + $merchant)), 'revision' => (int) ($row['revision'] ?? 0), 'tick' => $tick, 'merchant' => $merchant];
    }

    private function nowMs(): int
    {
        return (int) $this->clock->now()->format('Uv');
    }

    /** @return array<string,Listing> */
    public function listings(string $port, int $rank, ?int $now = null, bool $historical = false): array
    {
        $now ??= $this->nowMs();
        $streams = $this->shipping->streams([$port], $now - $this->rules->merchantWindowMs())[$port] ?? [];
        // One indexed seek per touched good. The first later change holds the state at arrival.
        $sql = $historical ? 'SELECT s.*, (SELECT previous_state FROM market_stock_change
            WHERE port_id=BINARY s.settlement_id AND commodity_id=BINARY s.commodity_id AND changed_ms>?
            ORDER BY changed_ms LIMIT 1) AS previous_state FROM port_stock s WHERE settlement_id=?'
            : 'SELECT * FROM port_stock WHERE settlement_id=?';
        $rows = [];
        foreach ($this->db->iterateAssociative($sql, $historical ? [$now, $port] : [$port]) as $row) {
            $rows[(string) $row['commodity_id']] = isset($row['previous_state'])
                ? json_decode((string) $row['previous_state'], true, 8, \JSON_THROW_ON_ERROR)
                : $row;
        }
        $list = [];
        foreach ($this->rules->lines($port, $rank, $this->rules->tick(intdiv($now, 1000))) as $key => $default) {
            $list[$key] = $this->project($port, $rank, $key, $default, $rows[$key] ?? [], $now, $streams[$key] ?? []);
        }

        return $list;
    }

    /**
     * One clock reading for every selected port.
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
        $now = $this->nowMs();
        $tick = $this->rules->tick(intdiv($now, 1000));
        $ports = array_keys($ranks);
        $streams = $this->shipping->streams($ports, $now - $this->rules->merchantWindowMs());
        $rows = array_column($this->db->fetchAllAssociative(
            'SELECT * FROM port_stock WHERE commodity_id = ? AND settlement_id IN (?)',
            [$commodity, $ports], [ParameterType::STRING, ArrayParameterType::STRING]
        ), null, 'settlement_id');
        $list = [];
        foreach ($ranks as $id => $rank) {
            $default = $this->rules->lines($id, $rank, $tick)[$commodity] ?? throw new \LogicException('Not listed: '.$commodity);
            $list[$id] = $this->project($id, $rank, $commodity, $default, $rows[$id] ?? [], $now, $streams[$id][$commodity] ?? []);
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
        $tick = $this->rules->tick(intdiv($now, 1000));
        $streams = $this->shipping->streams(null, $now - $this->rules->merchantWindowMs());
        $rows = [];
        foreach ($this->db->iterateAssociative('SELECT settlement_id, commodity_id, units, tick, merchant_flow, reserve_units, base_minor, recovery_units FROM port_stock') as $row) {
            $rows[(string) $row['settlement_id']][(string) $row['commodity_id']] = $row;
        }
        foreach ($ports as $port) {
            foreach ($this->rules->lines($port['id'], $port['rank'], $tick) as $key => $default) {
                $listing = $this->project($port['id'], $port['rank'], $key, $default, $rows[$port['id']][$key] ?? [], $now, $streams[$port['id']][$key] ?? []);
                yield ['port' => $port['id'], 'commodity' => $key, 'line' => $listing['line'], 'basis' => $listing['stock']];
            }
        }
    }

    /**
     * The public buy and sell price of every listed line on the map, or of one good, now, next to the
     * price the same line posts calm and at rest (no regional event, untouched, at its target, with
     * no merchant calls), so a regional event moves the recorded price like any other change. One
     * read of the stock table and one pass over the timetable: merchant units are stock, so the
     * price is the one boards post (docs/economy.md#merchant-supply).
     *
     * @param list<array{id:string,rank:int}> $ports
     *
     * @return \Generator<int,array{port:string,commodity:string,quote:PublicQuote,default:PublicQuote}>
     */
    public function publicQuotes(array $ports, ?string $commodity = null): \Generator
    {
        $now = $this->nowMs();
        $tick = $this->rules->tick(intdiv($now, 1000));
        // One port reads only its own routes; more read the whole timetable once.
        $streams = $this->shipping->streams(\count($ports) <= 1 ? array_column($ports, 'id') : null, $now - $this->rules->merchantWindowMs());
        $rows = [];
        $sql = 'SELECT * FROM port_stock'.(null === $commodity ? '' : ' WHERE commodity_id = ?');
        foreach ($this->db->iterateAssociative($sql, null === $commodity ? [] : [$commodity]) as $row) {
            $rows[(string) $row['settlement_id']][(string) $row['commodity_id']] = $row;
        }
        foreach ($ports as $port) {
            $lines = $this->rules->lines($port['id'], $port['rank'], $tick);
            $calm = $this->rules->calmLines($port['id'], $port['rank']);
            foreach (null === $commodity ? $lines : array_intersect_key($lines, [$commodity => true]) as $key => $default) {
                $listing = $this->project($port['id'], $port['rank'], $key, $default, $rows[$port['id']][$key] ?? [], $now, $streams[$port['id']][$key] ?? []);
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
        [$row, $now, $streams, $default] = $this->lockRow($port, $rank, $key);

        return $this->project($port, $rank, $key, $default, $row, $now, $streams);
    }

    /**
     * Lock one stock row, creating it first at the untouched line's stock (its calm target
     * advanced through any regional event) so creating a row never moves a price.
     *
     * @return array{0:array<string,mixed>,1:int,2:list<Stream>,3:Line}
     */
    private function lockRow(string $port, int $rank, string $key): array
    {
        $now = $this->nowMs();
        $tick = $this->rules->tick(intdiv($now, 1000));
        $default = $this->rules->lines($port, $rank, $tick)[$key] ?? throw new \DomainException('Unknown commodity.');
        $this->db->executeStatement('INSERT INTO port_stock (settlement_id,commodity_id,units,tick) VALUES (?,?,?,?) ON DUPLICATE KEY UPDATE units=units', [$port, $key, $this->rules->rest($port, $rank, $key, $tick), $tick]);
        $row = $this->db->fetchAssociative('SELECT * FROM port_stock WHERE settlement_id=? AND commodity_id=? FOR UPDATE', [$port, $key]);
        if (false === $row) {
            throw new \LogicException('Missing stock.');
        }

        $this->db->executeStatement('INSERT INTO market_stock_change (port_id,commodity_id,changed_ms,previous_state) VALUES (?,?,?,?) ON DUPLICATE KEY UPDATE changed_ms=changed_ms',
            [$port, $key, $this->nowMs(), json_encode(0 === (int) $row['revision'] ? [] : $row, \JSON_THROW_ON_ERROR)]);

        return [$row, $now, $this->shipping->streams([$port], $now - $this->rules->merchantWindowMs())[$port][$key] ?? [], $default];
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
            [$row, $now, $streams, $default] = $this->lockRow($id, $rank, $key);
            $old = $this->project($id, $rank, $key, $default, $row, $now, $streams);
            // A reset returns the line to an untouched one: its calm target advanced through any event.
            $rest = $this->rules->rest($id, $rank, $key, $old['tick']);
            if ($revision !== $old['revision'] || $seen !== $old['stock']) {
                throw new \DomainException('This market changed. Review the current stock and try again.');
            }
            // The stock the admin sets includes the merchant units of this moment, sized for the new
            // reserve, so the next read shows exactly that stock. A reset starts from the default
            // reserve and adds the merchant units like an untouched line.
            $merchant = $reset ? 0 : $this->rules->merchant(['target' => $target, 'value' => $price, 'flow' => $recovery, 'swing' => $default['swing']], $streams, $now);
            $values = [
                'revision' => $revision + 1, 'units' => $reset ? $rest : $stock, 'tick' => $old['tick'],
                // price_stock is no longer read; it keeps the live stock so a rolled-back release resumes from it.
                'price_stock' => $reset ? $rest : $stock, 'merchant_flow' => $merchant, 'reserve_units' => $reset ? null : $target,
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
