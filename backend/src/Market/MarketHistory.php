<?php

declare(strict_types=1);

namespace App\Market;

use App\Economy\CommandInput;
use App\World\WorldMap;
use Doctrine\DBAL\Connection;
use Psr\Clock\ClockInterface;
use Symfony\Component\DependencyInjection\Attribute\Autowire;
use Symfony\Contracts\Cache\CacheInterface;
use Symfony\Contracts\Cache\ItemInterface;

/**
 * Half-hourly price history (docs/economy.md#price-history). The cron samples every line once per
 * tick and writes a row only where the public price moved or captains traded since the previous
 * sample; a line without rows sits at its default. Settlement `*` holds the map average of a good.
 * Prices come only from PortMarket::publicQuotes, so a change to how lines are priced changes the
 * history with it.
 *
 * @phpstan-import-type PublicQuote from MarketRules
 * @phpstan-import-type EventView from MarketMoves
 *
 * @phpstan-type Price array{buy:int,sell:int}
 * @phpstan-type Point array{tick:int,atMs:int,buy:int,sell:int,bought:int,sold:int}
 * @phpstan-type Series array{port:?string,commodity:string,ports:int,tickMs:int,from:int,opening:array{buy:int,sell:int,recorded:bool},points:list<Point>,live:array{tick:int,atMs:int,buy:int,sell:int},events:list<EventView>}
 * @phpstan-type Sample array{tick:int,lines:int,written:int,pruned:int,ms:int}
 */
final class MarketHistory
{
    public const MAP = '*';
    /** Receipts of the last seconds may still be committing: they count in the next sample. */
    private const GRACE_SECONDS = 15;
    /** After a cron outage, one sample counts at most this many ticks of trades. */
    private const CATCH_UP_TICKS = 48;
    /** "Live" means fresh within about a minute (decisions.md, 2026-12-15). */
    private const CACHE_SECONDS = 60;
    private const CHUNK = 500;

    public function __construct(
        private readonly Connection $db,
        private readonly PortMarket $market,
        private readonly MarketRules $rules,
        private readonly MarketMoves $moves,
        private readonly WorldMap $world,
        private readonly ClockInterface $clock,
        private readonly CacheInterface $cache,
        #[Autowire('%app.market.history_ticks%')]
        private readonly int $keepTicks,
    ) {
    }

    /**
     * Record this tick's sample once. Returns null when this tick is already recorded.
     *
     * @return Sample|null
     */
    public function record(): ?array
    {
        $started = hrtime(true);
        $now = $this->clock->now()->setTimezone(new \DateTimeZone('UTC'));
        $tick = $this->rules->tick($now->getTimestamp());
        $cutoff = $now->sub(new \DateInterval('PT'.self::GRACE_SECONDS.'S'));

        return $this->db->transactional(function () use ($started, $now, $tick, $cutoff): ?array {
            $fresh = $this->db->executeStatement(
                'INSERT IGNORE INTO market_history_tick (tick, cutoff, recorded_at, lines_written, rows_pruned, duration_ms) VALUES (?, ?, ?, 0, 0, 0)',
                [$tick, $cutoff->format('Y-m-d H:i:s'), $now->format('Y-m-d H:i:s')],
            );
            if (0 === $fresh) {
                return null;
            }
            $previous = $this->db->fetchOne('SELECT cutoff FROM market_history_tick WHERE tick < ? ORDER BY tick DESC LIMIT 1', [$tick]);
            $floor = $this->at($tick - (false === $previous ? 1 : self::CATCH_UP_TICKS));
            $from = false === $previous ? $floor : max($floor, (string) $previous);
            $volumes = $this->volumes($from, $cutoff->format('Y-m-d H:i:s'));
            $pruned = $this->prune($tick - $this->keepTicks + 1);
            $last = $this->latest();

            $rows = $map = [];
            $lines = 0;
            foreach ($this->market->publicQuotes($this->ports()) as ['port' => $port, 'commodity' => $id, 'quote' => $quote, 'default' => $default]) {
                ++$lines;
                [$bought, $sold] = $volumes[$port][$id] ?? [0, 0];
                $sum = $map[$id] ?? ['buy' => 0, 'sell' => 0, 'defaultBuy' => 0, 'defaultSell' => 0, 'count' => 0, 'bought' => 0, 'sold' => 0];
                $map[$id] = [
                    'buy' => $sum['buy'] + $quote['buy'], 'sell' => $sum['sell'] + $quote['sell'],
                    'defaultBuy' => $sum['defaultBuy'] + $default['buy'], 'defaultSell' => $sum['defaultSell'] + $default['sell'],
                    'count' => $sum['count'] + 1, 'bought' => $sum['bought'] + $bought, 'sold' => $sum['sold'] + $sold,
                ];
                if ($bought + $sold > 0 || self::moved($last[$port][$id] ?? $default, $quote)) {
                    $rows[] = [$port, $id, $tick, $quote['buy'], $quote['sell'], $bought, $sold];
                }
            }
            foreach ($map as $id => $sum) {
                $quote = ['buy' => self::mean($sum['buy'], $sum['count']), 'sell' => self::mean($sum['sell'], $sum['count'])];
                $default = ['buy' => self::mean($sum['defaultBuy'], $sum['count']), 'sell' => self::mean($sum['defaultSell'], $sum['count'])];
                if ($sum['bought'] + $sum['sold'] > 0 || self::moved($last[self::MAP][$id] ?? $default, $quote)) {
                    $rows[] = [self::MAP, $id, $tick, $quote['buy'], $quote['sell'], $sum['bought'], $sum['sold']];
                }
            }
            foreach (array_chunk($rows, self::CHUNK) as $chunk) {
                $this->db->executeStatement(
                    'INSERT IGNORE INTO market_history (settlement_id, commodity_id, tick, buy_minor, sell_minor, bought_units, sold_units) VALUES '.implode(',', array_fill(0, \count($chunk), '(?, ?, ?, ?, ?, ?, ?)')),
                    array_merge(...$chunk),
                );
                $this->db->executeStatement(
                    'INSERT INTO market_history_last (settlement_id, commodity_id, tick, buy_minor, sell_minor) VALUES '.implode(',', array_fill(0, \count($chunk), '(?, ?, ?, ?, ?)'))
                    .' ON DUPLICATE KEY UPDATE tick = VALUES(tick), buy_minor = VALUES(buy_minor), sell_minor = VALUES(sell_minor)',
                    array_merge(...array_map(static fn (array $r): array => \array_slice($r, 0, 5), $chunk)),
                );
            }
            $ms = intdiv(hrtime(true) - $started, 1_000_000);
            $this->db->update('market_history_tick', ['lines_written' => \count($rows), 'rows_pruned' => $pruned, 'duration_ms' => $ms], ['tick' => $tick]);

            return ['tick' => $tick, 'lines' => $lines, 'written' => \count($rows), 'pruned' => $pruned, 'ms' => $ms];
        });
    }

    /**
     * Recorded prices of one good at one port, or its map average, over the kept ticks, ending with
     * the live public price. Cached for a minute; reads at most the kept rows plus one.
     *
     * @return Series
     */
    public function series(string $commodity, ?string $port): array
    {
        if (null === CommandInput::catalogId($commodity) || !$this->rules->known($commodity)) {
            throw new MarketRefusal('unknown_goods', 'Unknown commodity.', 422);
        }
        if (null !== $port) {
            $town = $this->world->settlement($port) ?? throw new MarketRefusal('port_unknown', 'Unknown port.', 404);
            if (!isset($this->rules->calmLines($port, $town['rank'])[$commodity])) {
                throw new MarketRefusal('not_traded', $town['name'].' does not trade '.$this->rules->name($commodity).'.', 409);
            }
        }
        $now = $this->clock->now()->getTimestamp();
        $key = 'market_history_'.$this->rules->version($this->rules->tick($now)).'_'.($port ?? 'map').'_'.$commodity.'_'.intdiv($now, self::CACHE_SECONDS);

        /** @var Series */
        return $this->cache->get($key, function (ItemInterface $item) use ($commodity, $port): array {
            $item->expiresAfter(self::CACHE_SECONDS);

            return $this->build($commodity, $port);
        });
    }

    /** @return Series */
    private function build(string $commodity, ?string $port): array
    {
        $now = $this->clock->now();
        $tick = $this->rules->tick($now->getTimestamp());
        $from = max(0, $tick - $this->keepTicks + 1);
        $where = null === $port ? self::MAP : $port;
        $ports = null === $port ? $this->ports() : [['id' => $port, 'rank' => $this->world->settlement($port)['rank'] ?? 1]];
        $live = $default = ['buy' => 0, 'sell' => 0];
        $count = 0;
        foreach ($this->market->publicQuotes($ports, $commodity) as $line) {
            ++$count;
            foreach (['buy', 'sell'] as $side) {
                $live[$side] += $line['quote'][$side];
                $default[$side] += $line['default'][$side];
            }
        }
        if (0 === $count) {
            throw new MarketRefusal('not_traded', 'No town trades '.$this->rules->name($commodity).'.', 409);
        }
        $points = array_map(fn (array $r): array => [
            'tick' => (int) $r['tick'], 'atMs' => $this->rules->tickStartMs((int) $r['tick']),
            'buy' => (int) $r['buy_minor'], 'sell' => (int) $r['sell_minor'], 'bought' => (int) $r['bought_units'], 'sold' => (int) $r['sold_units'],
        ], $this->db->fetchAllAssociative(
            'SELECT tick, buy_minor, sell_minor, bought_units, sold_units FROM market_history WHERE settlement_id = ? AND commodity_id = ? AND tick >= ? ORDER BY tick LIMIT '.$this->keepTicks,
            [$where, $commodity, $from],
        ));
        $before = $this->db->fetchAssociative(
            'SELECT buy_minor, sell_minor FROM market_history WHERE settlement_id = ? AND commodity_id = ? AND tick < ? ORDER BY tick DESC LIMIT 1',
            [$where, $commodity, $from],
        );
        $opening = false === $before
            ? ['buy' => self::mean($default['buy'], $count), 'sell' => self::mean($default['sell'], $count), 'recorded' => false]
            : ['buy' => (int) $before['buy_minor'], 'sell' => (int) $before['sell_minor'], 'recorded' => true];

        return [
            'port' => $port, 'commodity' => $commodity, 'ports' => $count, 'tickMs' => $this->rules->tickStartMs(1),
            'from' => $from, 'opening' => $opening, 'points' => $points,
            'live' => ['tick' => $tick, 'atMs' => (int) $now->format('Uv'), 'buy' => self::mean($live['buy'], $count), 'sell' => self::mean($live['sell'], $count)],
            'events' => $this->annotations($commodity, $port, $from, $tick),
        ];
    }

    /**
     * The regional events that moved this good inside the window: the port's region, or every
     * region for the map average. They are part of the price already; these only name them.
     *
     * @return list<EventView>
     */
    private function annotations(string $commodity, ?string $port, int $from, int $tick): array
    {
        $region = null === $port ? null : $this->rules->events()->region($port);
        if (null !== $port && null === $region) {
            return [];
        }

        return $this->moves->eventsSince($from, $tick, $region, $commodity);
    }

    /** @return list<array{id:string,rank:int}> */
    private function ports(): array
    {
        return array_map(static fn (array $s): array => ['id' => $s['id'], 'rank' => $s['rank']], $this->world->region()['settlements']);
    }

    private function at(int $tick): string
    {
        return (new \DateTimeImmutable('@'.intdiv($this->rules->tickStartMs(max(0, $tick)), 1000)))->format('Y-m-d H:i:s');
    }

    /** Units captains bought from and sold to each line, from the market receipts in [from, to).
     * @return array<string,array<string,array{int,int}>>
     */
    private function volumes(string $from, string $to): array
    {
        $out = [];
        $rows = $this->db->fetchAllAssociative(
            "SELECT JSON_VALUE(response, '$.settlementId') AS port, JSON_VALUE(response, '$.commodity') AS commodity, JSON_VALUE(response, '$.side') AS side, SUM(JSON_VALUE(response, '$.units')) AS units
             FROM action_receipt WHERE command = 'market' AND created_at >= ? AND created_at < ? GROUP BY port, commodity, side",
            [$from, $to],
        );
        foreach ($rows as $row) {
            $pair = $out[(string) $row['port']][(string) $row['commodity']] ?? [0, 0];
            $pair['buy' === $row['side'] ? 0 : 1] += (int) $row['units'];
            $out[(string) $row['port']][(string) $row['commodity']] = $pair;
        }

        return $out;
    }

    /**
     * Delete rows older than the kept ticks, except each line's latest, which stays its opening price.
     * A range on the tick index plus a primary-key probe of market_history_last per old row.
     */
    private function prune(int $before): int
    {
        $this->db->executeStatement('DELETE FROM market_history_tick WHERE tick < ?', [$before]);

        return (int) $this->db->executeStatement(
            'DELETE h FROM market_history h
             LEFT JOIN market_history_last l ON l.settlement_id = h.settlement_id AND l.commodity_id = h.commodity_id AND l.tick = h.tick
             WHERE h.tick < ? AND l.tick IS NULL',
            [$before],
        );
    }

    /**
     * Each line's latest recorded price: one row per line that ever moved, so the read stays bounded
     * by the number of listed lines whatever the retention.
     *
     * @return array<string,array<string,Price>>
     */
    private function latest(): array
    {
        $out = [];
        $rows = $this->db->fetchAllAssociative('SELECT settlement_id, commodity_id, buy_minor, sell_minor FROM market_history_last');
        foreach ($rows as $row) {
            $out[(string) $row['settlement_id']][(string) $row['commodity_id']] = ['buy' => (int) $row['buy_minor'], 'sell' => (int) $row['sell_minor']];
        }

        return $out;
    }

    /** @param Price $was
     * @param Price $now
     */
    private static function moved(array $was, array $now): bool
    {
        return $was['buy'] !== $now['buy'] || $was['sell'] !== $now['sell'];
    }

    private static function mean(int $sum, int $count): int
    {
        return intdiv(2 * $sum + $count, 2 * $count);
    }
}
