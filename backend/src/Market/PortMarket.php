<?php

declare(strict_types=1);

namespace App\Market;

use App\Audit\AuditLog;
use App\Audit\AuditType;
use App\Crisis\Crises;
use App\Entity\User;
use App\Movement\Shipping;
use Doctrine\DBAL\ArrayParameterType;
use Doctrine\DBAL\Connection;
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
    /** Transaction-local marker beyond any supported UTC date. Replaced before commit. */
    private const NEW_ROW = 4294967295;

    public function __construct(private readonly Connection $db, private readonly MarketRules $rules, private readonly Shipping $shipping, private readonly ClockInterface $clock, private readonly AuditLog $audit, private readonly ?SupplyWeather $weather = null, private readonly ?Crises $crises = null)
    {
    }

    /**
     * With every listed food at the target tick, food() stops before the first landing.
     *
     * @param array<string,int>                             $ranks
     * @param array<string,array<string,array<string,mixed>>> $rows
     *
     * @return array<string,\Closure(int):int>
     */
    private function forecasts(array $ranks, array $rows, int $now, ?string $only): array
    {
        if (null === $this->weather || (null !== $only && !in_array($only, FoodStores::IDS, true))) {
            return [];
        }
        $tick = $this->rules->tick(intdiv($now, 1000));
        $ports = [];
        foreach ($ranks as $port => $rank) {
            $lines = $this->rules->calmLines($port, $rank);
            foreach (FoodStores::IDS as $good) {
                if (isset($lines[$good]) && (int) ($rows[$port][$good]['tick'] ?? -1) !== $tick) {
                    $ports[] = $port;
                    break;
                }
            }
        }

        return $this->weather->departures($ports, $now);
    }

    /**
     * A single clock and one set of balances for both quotes and writes. The merchant
     * overlay is added only after the town has advanced its own stores.
     *
     * @param array<string,array<string,mixed>>    $rows
     * @param array<string,list<Stream>>           $streams
     * @param array<string,\Closure(int):int>|null $forecasts
     *
     * @return array<string,Listing>
     */
    private function project(string $port, int $rank, array $rows, int $nowMs, array $streams, ?string $only = null, ?array $forecasts = null, bool $lock = false): array
    {
        $tick = $this->rules->tick(intdiv($nowMs, 1000));
        $forecasts ??= $this->forecasts([$port => $rank], [$port => $rows], $nowMs, $only);
        $pace = $forecasts[$port] ?? null;
        $food = null === $only || in_array($only, FoodStores::IDS, true) ? $this->rules->food($port, $rank, $tick, $rows, $pace) : [];
        $late = $food && $this->rules->events()->foodDelays($port, $rank, $tick, $tick + 1);
        $list = [];
        foreach ($this->rules->lines($port, $rank, $tick) as $key => $default) {
            if (null !== $only && $key !== $only && !isset($food[$key])) {
                continue;
            }
            $row = $rows[$key] ?? [];
            $policy = static function (array $line) use ($row): array {
                /** @var Line $line */
                return FoodStores::policy($line, $row);
            };
            $line = $policy($default);
            $cause = $this->rules->events()->cause($port, $key, $tick);
            if (null !== $cause && !isset($row['reserve_units'], $row['base_minor'])) {
                $line['cause'] = $cause;
            } elseif ($late && isset($food[$key]) && !isset($row['recovery_units']) && $key !== $this->rules->trade($port)['export']) {
                $line['cause'] = $this->rules->events()->foodDelayCause();
            }
            $merchant = $this->rules->merchant($line, $streams[$key] ?? [], $nowMs);
            $units = $food[$key] ?? ([] === $row
                ? $this->rules->rest($port, $rank, $key, $tick)
                : $this->rules->advance($port, $rank, $key, (int) $row['units'] - (int) ($row['merchant_flow'] ?? 0), (int) ($row['tick'] ?? $tick), $tick, $policy));
            $list[$key] = ['line' => $line, 'stock' => max(0, min(2 * $line['target'], $units + $merchant)), 'revision' => (int) ($row['revision'] ?? 0), 'tick' => $tick, 'merchant' => $merchant];
        }

        $list = $this->rules->priceFood($list, $rank);
        $trade = $this->rules->trade($port);

        return $this->crises?->dress($port, $list, $tick, [$trade['export'], ...$trade['makes']], $lock) ?? $list;
    }

    // Retain assignments whose last cargo can still be unloading, even after reassignment.
    private function earliestCall(int $now): int
    {
        return $now - $this->rules->merchantWindowMs();
    }

    private function nowMs(): int
    {
        return (int) $this->clock->now()->format('Uv');
    }

    /** @return array<string,Listing> */
    public function listings(string $port, int $rank, ?int $now = null, bool $historical = false): array
    {
        $now ??= $this->nowMs();
        $streams = $this->shipping->streams([$port], $this->earliestCall($now), $now)[$port] ?? [];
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

        $forecasts = $historical ? $this->weather?->departures([$port], $now) : null;

        return $this->project($port, $rank, $rows, $now, $streams, forecasts: $forecasts);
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
        $list = [];
        foreach ($this->batch($commodity, $ranks, $this->nowMs()) as $id => $items) {
            $list[$id] = $items[$commodity] ?? throw new \LogicException('Not listed: '.$commodity);
        }

        return $list;
    }

    /**
     * Food projections always include every listed substitute, even at ports without grain.
     *
     * @param array<string,int> $ranks
     *
     * @return \Generator<string,array<string,Listing>>
     */
    public function batch(string $commodity, array $ranks, int $now): \Generator
    {
        if (!$ranks) {
            return;
        }
        $ports = array_keys($ranks);
        $streams = $this->shipping->streams($ports, $this->earliestCall($now), $now);
        $rows = [];
        $goods = in_array($commodity, FoodStores::IDS, true) ? FoodStores::IDS : [$commodity];
        foreach ($this->db->iterateAssociative(
            'SELECT * FROM port_stock WHERE commodity_id IN (?) AND settlement_id IN (?)',
            [$goods, $ports], [ArrayParameterType::STRING, ArrayParameterType::STRING]
        ) as $row) {
            $rows[(string) $row['settlement_id']][(string) $row['commodity_id']] = $row;
        }
        $forecasts = $this->forecasts($ranks, $rows, $now, $commodity);
        foreach ($ranks as $id => $rank) {
            yield $id => $this->project($id, $rank, $rows[$id] ?? [], $now, $streams[$id] ?? [], $commodity, $forecasts);
        }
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
        $streams = $this->shipping->streams(null, $this->earliestCall($now), $now);
        $rows = [];
        foreach ($this->db->iterateAssociative('SELECT settlement_id, commodity_id, units, tick, merchant_flow, reserve_units, base_minor, recovery_units FROM port_stock') as $row) {
            $rows[(string) $row['settlement_id']][(string) $row['commodity_id']] = $row;
        }
        $forecasts = $this->forecasts(array_column($ports, 'rank', 'id'), $rows, $now, null);
        foreach ($ports as $port) {
            foreach ($this->project($port['id'], $port['rank'], $rows[$port['id']] ?? [], $now, $streams[$port['id']] ?? [], null, $forecasts) as $key => $listing) {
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
        // One port reads only its own routes; more read the whole timetable once.
        $streams = $this->shipping->streams(\count($ports) <= 1 ? array_column($ports, 'id') : null, $this->earliestCall($now), $now);
        $rows = [];
        $goods = in_array($commodity, FoodStores::IDS, true) ? FoodStores::IDS : [$commodity];
        $where = $params = [];
        if (1 === count($ports)) {
            $where[] = 'settlement_id IN (?)';
            $params[] = [$ports[0]['id']];
        }
        if (null !== $commodity) {
            $where[] = 'commodity_id IN (?)';
            $params[] = $goods;
        }
        $sql = 'SELECT * FROM port_stock'.($where ? ' WHERE '.implode(' AND ', $where) : '');
        foreach ($this->db->iterateAssociative($sql, $params, array_fill(0, count($params), ArrayParameterType::STRING)) as $row) {
            $rows[(string) $row['settlement_id']][(string) $row['commodity_id']] = $row;
        }
        $forecasts = $this->forecasts(array_column($ports, 'rank', 'id'), $rows, $now, $commodity);
        foreach ($ports as $port) {
            $lines = $this->project($port['id'], $port['rank'], $rows[$port['id']] ?? [], $now, $streams[$port['id']] ?? [], $commodity, $forecasts);
            $calm = $this->rules->calmLines($port['id'], $port['rank']);
            foreach ($lines as $key => $listing) {
                if (null !== $commodity && $commodity !== $key) {
                    continue;
                }
                yield [
                    'port' => $port['id'], 'commodity' => $key,
                    'quote' => $this->rules->publicQuote($listing['line'], $listing['stock']),
                    'default' => $this->rules->publicQuote($calm[$key], $calm[$key]['target']),
                ];
            }
        }
    }

    /** @return Listing */
    public function lock(string $port, int $rank, string $key): array
    {
        return $this->lockRows($port, $rank, $key)[0];
    }

    /**
     * Called inside the order/admin transaction. Even first inserts acquire the same
     * lexical locks. Timestamp after waiting, then journal and advance every sibling.
     * The caller writes the requested line or rolls back the entire group.
     *
     * @return array{Listing,int,list<Stream>}
     */
    private function lockRows(string $port, int $rank, string $key): array
    {
        $lines = $this->rules->calmLines($port, $rank);
        if (!isset($lines[$key])) {
            throw new \DomainException('Unknown commodity.');
        }
        $keys = in_array($key, FoodStores::IDS, true) ? array_intersect(FoodStores::IDS, array_keys($lines)) : [$key];
        $rows = [];
        foreach ($keys as $id) {
            $this->db->executeStatement('INSERT INTO port_stock (settlement_id,commodity_id,units,tick) VALUES (?,?,0,?) ON DUPLICATE KEY UPDATE units=units', [$port, $id, self::NEW_ROW]);
            $row = $this->db->fetchAssociative('SELECT * FROM port_stock WHERE settlement_id=? AND commodity_id=? FOR UPDATE', [$port, $id]);
            if (false === $row) {
                throw new \LogicException('Missing stock.');
            }
            $rows[$id] = self::NEW_ROW === (int) $row['tick'] ? [] : $row;
        }
        $now = $this->nowMs();
        $streams = $this->shipping->streams([$port], $this->earliestCall($now), $now)[$port] ?? [];
        $list = $this->project($port, $rank, $rows, $now, $streams, $key, lock: true);
        foreach ($rows as $id => $row) {
            $this->db->executeStatement('INSERT INTO market_stock_change (port_id,commodity_id,changed_ms,previous_state) VALUES (?,?,?,?) ON DUPLICATE KEY UPDATE changed_ms=changed_ms',
                [$port, $id, $now, json_encode($row, \JSON_THROW_ON_ERROR)]);
            if ($id !== $key) {
                $item = $list[$id];
                $this->db->update('port_stock', ['units' => $item['stock'], 'price_stock' => $item['stock'], 'tick' => $item['tick'], 'merchant_flow' => $item['merchant'], 'revision' => $item['revision'] + 1], ['settlement_id' => $port, 'commodity_id' => $id]);
            }
        }

        return [$list[$key], $now, $streams[$key] ?? []];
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
            [$old, $now, $streams] = $this->lockRows($id, $rank, $key);
            $default = $old['line'];
            $pace = $reset && in_array($key, FoodStores::IDS, true) ? ($this->weather?->departures([$id], $now)[$id] ?? null) : null;
            $rest = $reset ? ($this->rules->food($id, $rank, $old['tick'], [], $pace)[$key] ?? $this->rules->rest($id, $rank, $key, $old['tick'])) : 0;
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
