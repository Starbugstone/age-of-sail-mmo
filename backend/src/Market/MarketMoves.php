<?php

declare(strict_types=1);

namespace App\Market;

use App\World\WorldMap;
use Doctrine\DBAL\ArrayParameterType;
use Doctrine\DBAL\Connection;
use Psr\Clock\ClockInterface;
use Symfony\Contracts\Cache\CacheInterface;
use Symfony\Contracts\Cache\ItemInterface;

/**
 * The public market moves feed (docs/economy.md#market-moves). A trade whose order moves the
 * line's price by THRESHOLD_BP or more writes one row in the trade's own transaction, keyed by its
 * receipt, so a replay or a rollback never leaves a duplicate or an orphan. The public feed is
 * one bounded read of the newest rows, cached for a minute. Names are read when the feed is
 * served, so an account's opt-out also hides entries written before it. Regional market events
 * are written by the cron once they start (recordEvents), keyed by the event, so they too appear
 * once whatever the number of runs.
 *
 * Every number here is a tuning default, not a measured value.
 *
 * @phpstan-import-type Line from MarketRules
 *
 * @phpstan-type Row array{id:int,kind:string,captainId:int|null,captain:string|null,port:string|null,commodity:string|null,side:string|null,units:int|null,priceBefore:int|null,priceAfter:int|null,moveBp:int|null,atMs:int,eventKey:string|null}
 *
 * @phpstan-import-type Event from RegionalEvents
 *
 * @phpstan-type EventInfo array{kind:string,label:string,region:string,regionName:string,startMs:int,endMs:int,valuePercent:int,targetPercent:int}
 * @phpstan-type EventView array{key:string,kind:string,label:string,region:string,regionName:string,commodity:string,startMs:int,fullMs:int,easeMs:int,endMs:int,valuePercent:int,targetPercent:int,active:bool}
 * @phpstan-type Move array{id:int,kind:string,atMs:int,port:string|null,portName:string|null,commodity:string|null,side:string|null,units:int|null,priceBefore:int|null,priceAfter:int|null,moveBp:int|null,captain:string|null,own:bool,event?:EventInfo}
 * @phpstan-type Mine array{watch:list<string>,carried:list<string>,seenId:int|null,name:string|null}
 */
final class MarketMoves
{
    /** A move of 5% or more from one order is large. */
    public const THRESHOLD_BP = 500;
    /** ...when the order is also worth at least 20 silver, so a two-sack village order stays out. */
    public const MIN_TOTAL_MINOR = 2000;
    /** Entries in the public feed, newest first, no older than FEED_HOURS. */
    public const FEED_LIMIT = 30;
    public const FEED_HOURS = 24;
    /** Entries in the "while you were away" summary. */
    public const AWAY_LIMIT = 10;
    public const WATCH_LIMIT = 8;
    /** The cron deletes entries older than this, PRUNE_BATCH rows per statement. */
    public const KEEP_DAYS = 7;
    private const PRUNE_BATCH = 5000;
    private const CACHE_SECONDS = 60;
    private const COLUMNS = 'm.id, m.kind, m.event_key, m.captain_id, m.settlement_id, m.commodity_id, m.side, m.units, m.price_before_minor, m.price_after_minor, m.move_bp, m.created_at,
        CASE WHEN u.market_name_hidden = 0 AND u.suspended_at IS NULL THEN COALESCE(c.name, u.display_name) END AS captain
        FROM market_move m LEFT JOIN captain c ON c.id = m.captain_id LEFT JOIN user_account u ON u.id = c.user_id';

    public function __construct(private readonly Connection $db, private readonly MarketRules $rules, private readonly WorldMap $world, private readonly ClockInterface $clock, private readonly CacheInterface $cache)
    {
    }

    /**
     * Posted mid price of one unit at this pricing stock (stock less merchant lots): the live spot
     * price a board shows. This is the one place that names the pricing function.
     *
     * @param Line $line
     */
    public function price(array $line, int $basis): int
    {
        return $this->rules->mid($line, max(0, min(2 * $line['target'], $basis)));
    }

    /** Signed move from one price to the next in basis points, truncated toward zero. */
    public static function move(int $before, int $after): int
    {
        return $before > 0 ? intdiv(10000 * ($after - $before), $before) : 0;
    }

    public static function large(int $moveBp, int $totalMinor): bool
    {
        return abs($moveBp) >= self::THRESHOLD_BP && $totalMinor >= self::MIN_TOTAL_MINOR;
    }

    /**
     * Inside the trade transaction, after the receipt is written: one insert when the order is
     * large, nothing otherwise. Only captains trade on the server, so a guest never appears.
     * The bases are the pricing stock (stock less merchant lots) before and after the order, so
     * the move is the live spot price before against after.
     *
     * @param Line $line
     */
    public function recordOrder(int $captainId, int $receiptId, string $port, string $commodity, string $side, int $units, int $totalMinor, array $line, int $basisBefore, int $basisAfter, \DateTimeImmutable $now): bool
    {
        $before = $this->price($line, $basisBefore);
        $after = $this->price($line, $basisAfter);
        $move = self::move($before, $after);
        if (!self::large($move, $totalMinor)) {
            return false;
        }
        $this->db->insert('market_move', [
            'kind' => 'order', 'receipt_id' => $receiptId, 'captain_id' => $captainId, 'settlement_id' => $port, 'commodity_id' => $commodity,
            'side' => $side, 'units' => $units, 'price_before_minor' => $before, 'price_after_minor' => $after, 'move_bp' => $move,
            'created_at' => $now->setTimezone(new \DateTimeZone('UTC'))->format('Y-m-d H:i:s'),
        ]);

        return true;
    }

    /**
     * From the cron (app:cron:run): one `event` entry for each regional market event that started
     * in the last FEED_HOURS, dated at its start. Idempotent: the entry is keyed by the event
     * (`uniq_move_event`), so a second run, two overlapping runs or a run after a gap write
     * nothing twice. At most one event per region and window, so a run inserts a handful of rows.
     * The move is the event's full value shift; an untouched line's posted price moves by about
     * that once the ramp is complete.
     *
     * @return int entries written
     */
    public function recordEvents(\DateTimeImmutable $now): int
    {
        $tick = $this->rules->tick($now->getTimestamp());
        $since = $tick - $this->rules->tick(3600 * self::FEED_HOURS);
        $written = 0;
        foreach ($this->rules->events()->between($since, $tick + 1) as $event) {
            if ($event['start'] < $since || $event['start'] > $tick) {
                continue;
            }
            $at = (new \DateTimeImmutable('@'.intdiv($this->rules->tickStartMs($event['start']), 1000)))->format('Y-m-d H:i:s');
            $written += (int) $this->db->executeStatement(
                "INSERT INTO market_move (kind, event_key, commodity_id, move_bp, created_at) VALUES ('event', ?, ?, ?, ?) ON DUPLICATE KEY UPDATE id = id",
                [$event['key'], $event['commodity'], 100 * $event['valuePercent'], $at],
            );
        }

        return $written;
    }

    /**
     * Regional events that have started, in force now or ended within the last `days`, oldest
     * first (`GET /api/v1/markets/events` and the board's event notes). Pure: no database read.
     * Nothing about an event is shown before it starts.
     *
     * @return list<EventView>
     */
    public function events(\DateTimeImmutable $now, ?string $region = null, int $days = self::KEEP_DAYS): array
    {
        $tick = $this->rules->tick($now->getTimestamp());

        return $this->eventsSince($tick - $this->rules->tick(86400 * $days), $tick, $region);
    }

    /**
     * Started regional events in force at some tick of [from, tick], oldest first, of one region
     * and one good when given: the price chart's annotations. Pure: no database read.
     *
     * @return list<EventView>
     */
    public function eventsSince(int $from, int $tick, ?string $region = null, ?string $commodity = null): array
    {
        $events = $this->rules->events();
        $ramp = $events->rampTicks();
        $list = [];
        foreach ($events->between($from, $tick + 1) as $e) {
            if ($e['start'] > $tick || (null !== $region && $e['region'] !== $region) || (null !== $commodity && $e['commodity'] !== $commodity)) {
                continue;
            }
            $kind = $events->kind($e['kind']);
            $list[] = [
                'key' => $e['key'], 'kind' => $e['kind'], 'label' => $kind['label'] ?? $e['kind'], 'region' => $e['region'], 'regionName' => $events->regionName($e['region']),
                'commodity' => $e['commodity'], 'startMs' => $this->rules->tickStartMs($e['start']), 'fullMs' => $this->rules->tickStartMs($e['start'] + $ramp),
                'easeMs' => $this->rules->tickStartMs($e['end'] - $ramp), 'endMs' => $this->rules->tickStartMs($e['end']),
                'valuePercent' => $e['valuePercent'], 'targetPercent' => $e['targetPercent'], 'active' => $tick < $e['end'],
            ];
        }

        return $list;
    }

    /**
     * The newest entries of the last FEED_HOURS, at most FEED_LIMIT: one read of FEED_LIMIT rows
     * by primary key, cached for a minute and shared by every player.
     *
     * @return list<Row>
     */
    public function recent(): array
    {
        $now = $this->clock->now()->getTimestamp();

        /** @var list<Row> $rows */
        $rows = $this->cache->get('market_moves_'.intdiv($now, self::CACHE_SECONDS), function (ItemInterface $item): array {
            $item->expiresAfter(2 * self::CACHE_SECONDS);

            return array_map($this->row(...), $this->db->fetchAllAssociative('SELECT '.self::COLUMNS.' ORDER BY m.id DESC LIMIT '.self::FEED_LIMIT));
        });
        $since = 1000 * ($now - 3600 * self::FEED_HOURS);

        return array_values(array_filter($rows, static fn (array $r): bool => $r['atMs'] >= $since));
    }

    /**
     * @param list<Row> $rows
     *
     * @return list<Move>
     */
    public function present(array $rows, ?int $captainId): array
    {
        return array_map(function (array $r) use ($captainId): array {
            $port = null === $r['port'] ? null : $this->world->settlement($r['port']);

            $move = [
                'id' => $r['id'], 'kind' => $r['kind'], 'atMs' => $r['atMs'], 'port' => $r['port'], 'portName' => $port['name'] ?? null,
                'commodity' => $r['commodity'], 'side' => $r['side'], 'units' => $r['units'], 'priceBefore' => $r['priceBefore'], 'priceAfter' => $r['priceAfter'],
                'moveBp' => $r['moveBp'], 'captain' => $r['captain'], 'own' => null !== $captainId && $r['captainId'] === $captainId,
            ];
            $event = null === $r['eventKey'] ? null : $this->event($r['eventKey']);

            return null === $event ? $move : [...$move, 'event' => $event];
        }, $rows);
    }

    /**
     * What this captain's notices need: watched goods, goods in the hold, the seen mark and the
     * name the feed shows for them (null when the account opted out). Two indexed reads.
     *
     * @return Mine
     */
    public function mine(int $captainId): array
    {
        $row = $this->db->fetchAssociative(
            'SELECT c.watched_goods, c.market_moves_seen_id, CASE WHEN u.market_name_hidden = 0 THEN COALESCE(c.name, u.display_name) END AS name FROM captain c JOIN user_account u ON u.id = c.user_id WHERE c.id = ?',
            [$captainId],
        );
        $carried = $this->db->fetchFirstColumn("SELECT commodity_id FROM captain_cargo WHERE captain_id = ? AND store = 'hold' ORDER BY commodity_id", [$captainId]);

        return [
            'watch' => false === $row ? [] : $this->goods($row['watched_goods']),
            'carried' => array_map('strval', $carried),
            'seenId' => false === $row || null === $row['market_moves_seen_id'] ? null : (int) $row['market_moves_seen_id'],
            'name' => false === $row || null === $row['name'] ? null : (string) $row['name'],
        ];
    }

    /**
     * Moves in these goods by other captains after the seen mark (or in the last FEED_HOURS for a
     * captain who never marked one), newest first. One indexed read of at most AWAY_LIMIT + 1 rows.
     *
     * @param list<string> $goods
     *
     * @return array{entries:list<Row>,more:bool}
     */
    public function away(int $captainId, ?int $seenId, array $goods): array
    {
        if ([] === $goods) {
            return ['entries' => [], 'more' => false];
        }
        [$after, $value] = null === $seenId
            ? ['m.created_at >= ?', $this->clock->now()->setTimezone(new \DateTimeZone('UTC'))->modify('-'.self::FEED_HOURS.' hours')->format('Y-m-d H:i:s')]
            : ['m.id > ?', $seenId];
        $rows = $this->db->fetchAllAssociative(
            'SELECT '.self::COLUMNS.' WHERE m.commodity_id IN (?) AND '.$after.' AND (m.captain_id IS NULL OR m.captain_id <> ?) ORDER BY m.id DESC LIMIT '.(self::AWAY_LIMIT + 1),
            [$goods, $value, $captainId],
            [ArrayParameterType::STRING],
        );

        return ['entries' => array_map($this->row(...), \array_slice($rows, 0, self::AWAY_LIMIT)), 'more' => \count($rows) > self::AWAY_LIMIT];
    }

    /**
     * Replace the captain's watched goods. One UPDATE of the captain row: the list is a feed
     * preference, not economy state, so it keeps the captain revision.
     *
     * @param list<string> $goods known commodity ids, at most WATCH_LIMIT, no repeats
     */
    public function watch(int $captainId, array $goods): void
    {
        if (\count($goods) > self::WATCH_LIMIT || \count(array_unique($goods)) !== \count($goods)) {
            throw new MarketRefusal('invalid_watch', 'Watch at most '.self::WATCH_LIMIT.' different goods.', 422);
        }
        foreach ($goods as $id) {
            if (!$this->rules->known($id)) {
                throw new MarketRefusal('unknown_goods', 'Unknown commodity.', 422);
            }
        }
        $this->db->update('captain', ['watched_goods' => [] === $goods ? null : json_encode($goods, \JSON_THROW_ON_ERROR)], ['id' => $captainId]);
    }

    /** Move the seen mark forward to this entry, never past the newest entry and never back. */
    public function markSeen(int $captainId, int $throughId): void
    {
        $this->db->executeStatement(
            'UPDATE captain SET market_moves_seen_id = GREATEST(COALESCE(market_moves_seen_id, 0), LEAST(?, (SELECT COALESCE(MAX(id), 0) FROM market_move))) WHERE id = ?',
            [$throughId, $captainId],
        );
    }

    /** Delete entries older than KEEP_DAYS, in bounded batches (app:cron:run). */
    public function prune(\DateTimeImmutable $now): int
    {
        $cutoff = $now->setTimezone(new \DateTimeZone('UTC'))->modify('-'.self::KEEP_DAYS.' days')->format('Y-m-d H:i:s');
        $deleted = 0;
        do {
            $n = (int) $this->db->executeStatement('DELETE FROM market_move WHERE created_at < ? ORDER BY id LIMIT '.self::PRUNE_BATCH, [$cutoff]);
            $deleted += $n;
        } while (self::PRUNE_BATCH === $n);

        return $deleted;
    }

    /**
     * What the feed says about an event entry, read back from its key alone, so the entry keeps
     * its wording even if the schedule is later redrawn (a new APP_SECRET).
     *
     * @return EventInfo|null
     */
    public function event(string $key): ?array
    {
        if (1 !== preg_match('~^([a-z-]+)/\d+/([a-z-]+)/[a-z-]+/(\d+)-(\d+)$~', $key, $m)) {
            return null;
        }
        $events = $this->rules->events();
        $kind = $events->kind($m[2]);

        return null === $kind ? null : [
            'kind' => $m[2], 'label' => $kind['label'], 'region' => $m[1], 'regionName' => $events->regionName($m[1]),
            'startMs' => $this->rules->tickStartMs((int) $m[3]), 'endMs' => $this->rules->tickStartMs((int) $m[4]),
            'valuePercent' => $kind['valuePercent'], 'targetPercent' => $kind['targetPercent'],
        ];
    }

    /** @return list<string> */
    private function goods(mixed $json): array
    {
        $list = \is_string($json) ? json_decode($json, true) : null;

        return \is_array($list) ? array_values(array_filter($list, fn (mixed $id): bool => \is_string($id) && $this->rules->known($id))) : [];
    }

    /**
     * @param array<string,mixed> $r
     *
     * @return Row
     */
    private function row(array $r): array
    {
        $int = static fn (mixed $v): ?int => null === $v ? null : (int) $v;
        $str = static fn (mixed $v): ?string => null === $v ? null : (string) $v;

        return [
            'id' => (int) $r['id'], 'kind' => (string) $r['kind'], 'captainId' => $int($r['captain_id']), 'captain' => $str($r['captain']),
            'port' => $str($r['settlement_id']), 'commodity' => $str($r['commodity_id']), 'side' => $str($r['side']), 'units' => $int($r['units']),
            'priceBefore' => $int($r['price_before_minor']), 'priceAfter' => $int($r['price_after_minor']), 'moveBp' => $int($r['move_bp']),
            'atMs' => 1000 * (new \DateTimeImmutable((string) $r['created_at'], new \DateTimeZone('UTC')))->getTimestamp(),
            'eventKey' => $str($r['event_key'] ?? null),
        ];
    }
}
