<?php

declare(strict_types=1);

namespace App\Market;

use App\World\WorldMap;
use Psr\Cache\CacheItemPoolInterface;
use Psr\Clock\ClockInterface;
use Symfony\Component\Lock\LockFactory;

/**
 * The map-wide price index: for each good, the average of the posted mid price over the towns
 * that trade it, balanced between the towns that sell it cheap and the towns that pay dear
 * (MapAverage), plus the towns whose pricing stock sits furthest from its reserve. Prices move
 * with every order, but the index is a half-hourly snapshot: one survey per tick serves every
 * board (cached; cron warms it and an admin market edit drops it). The survey reads port_stock
 * once, outside any lock.
 *
 * The same pass keeps, under its own cache key, every listed line by good with its town's rank,
 * position and pricing stock: the destinations trade leads price against (docs/economy.md#trade-leads).
 * Each is a packed tuple [port, rank, x, z, target, value, flow, swing, basis, substituteBp], about half the size
 * of keyed arrays (about 0.8 MB serialized for the 6,840 lines of the 2026-12 map). Either cache
 * missing builds both from one survey, so a tick is surveyed once. Each kind has one cache key,
 * overwritten by the next tick's survey, so the cache does not grow with uptime.
 *
 * @phpstan-type Notable array{port:string,name:string,x:float,z:float,commodity:string,kind:'short'|'glut',ratio:int}
 * @phpstan-type Index array{tick:int,goods:array<string,array{average:int,ports:int}>,notable:list<Notable>}
 * @phpstan-type News array{port:string,name:string,commodity:string,kind:'short'|'glut',km:int}
 * @phpstan-type Destination array{0:string,1:int,2:float,3:float,4:int,5:int,6:int,7:int,8:int,9:?int}
 * @phpstan-type Destinations array{tick:int,goods:array<string,list<Destination>>}
 */
final class MarketIndex
{
    /** Pricing stock at or below this share of the reserve reads as a shortage, at or above GLUT as a glut. */
    public const SHORT = 75;
    public const GLUT = 125;
    /** Towns kept per good and kind, most extreme first. */
    private const KEEP = 4;
    private const LOCK = 'market-survey';
    /** How long a request waits for another's survey before surveying for itself. */
    private const WAIT_SECONDS = 5;
    /** Bumped by forget(): part of the stamp, so a survey from before an admin edit is stale. */
    private const GENERATION = 'market_generation';

    public function __construct(private readonly PortMarket $market, private readonly MarketRules $rules, private readonly WorldMap $world, private readonly ClockInterface $clock, private readonly CacheItemPoolInterface $cache, private readonly LockFactory $locks)
    {
    }

    private function tick(): int
    {
        return $this->rules->tick($this->clock->now()->getTimestamp());
    }

    /** This tick's stamp: rules version, tick and the admin edit generation (forget()). */
    private function stamp(int $tick): string
    {
        $generation = $this->cache->getItem(self::GENERATION);
        $g = $generation->isHit() ? $generation->get() : 0;

        return $this->rules->version($tick).'_'.$tick.'_'.(\is_int($g) ? $g : 0);
    }

    /**
     * The cached data of one kind if it was surveyed for this stamp, else null.
     *
     * @param 'index'|'leads' $kind
     *
     * @return array<mixed>|null
     */
    private function cached(string $kind, string $stamp): ?array
    {
        $item = $this->cache->getItem('market_'.$kind);
        $entry = $item->isHit() ? $item->get() : null;

        return \is_array($entry) && ($entry['stamp'] ?? null) === $stamp && \is_array($entry['data'] ?? null) ? $entry['data'] : null;
    }

    /**
     * One cache key per kind, holding the stamp it was surveyed for: a new tick overwrites it, so
     * the cache keeps one index and one destinations list however long the server runs. Surveys
     * are serialized by a lock, and every read checks the stamp, so a slow survey of an earlier
     * tick or from before an admin edit is never served as current.
     *
     * @param 'index'|'leads' $kind
     *
     * @return array<mixed>
     */
    private function current(string $kind): array
    {
        $data = $this->cached($kind, $this->stamp($this->tick()));
        if (null !== $data) {
            return $data;
        }
        // One survey at a time: a request that waits here reads what the first one published. The
        // wait is bounded (flock ignores the lock's TTL): past it, this request surveys for itself
        // and publishes nothing, so a stalled survey never holds every worker.
        $lock = $this->locks->createLock(self::LOCK, 60);
        $deadline = microtime(true) + self::WAIT_SECONDS;
        while (!$lock->acquire(false)) {
            if (microtime(true) >= $deadline) {
                $survey = $this->survey($this->tick());

                return 'index' === $kind ? $survey[0] : $survey[1];
            }
            usleep(100_000);
            $data = $this->cached($kind, $this->stamp($this->tick()));
            if (null !== $data) {
                return $data;
            }
        }
        try {
            // The stamp is taken before the survey reads stock: an admin edit after this point bumps
            // the generation, so what this survey publishes is already stale (forget()).
            $tick = $this->tick();
            $stamp = $this->stamp($tick);
            $data = $this->cached($kind, $stamp);
            if (null !== $data) {
                return $data;
            }
            [$index, $destinations] = $this->survey($tick);
            $this->cache->save($this->cache->getItem('market_index')->set(['stamp' => $stamp, 'data' => $index]));
            $this->cache->save($this->cache->getItem('market_leads')->set(['stamp' => $stamp, 'data' => $destinations]));

            return 'index' === $kind ? $index : $destinations;
        } finally {
            $lock->release();
        }
    }

    /** @return Index */
    public function snapshot(): array
    {
        /** @var Index */
        return $this->current('index');
    }

    /**
     * This tick's listed lines by good, for trade leads.
     *
     * @return Destinations
     */
    public function destinations(): array
    {
        /** @var Destinations */
        return $this->current('leads');
    }

    /**
     * Drop this tick's survey after an admin edit moved a price inside the tick. No lock: a survey
     * in flight took its stamp before this new generation, so whatever it publishes reads as stale.
     * False when the cache refused the write; the index then refreshes at the next tick.
     */
    public function forget(): bool
    {
        $generation = $this->cache->getItem(self::GENERATION);
        $g = $generation->isHit() ? $generation->get() : 0;
        $saved = $this->cache->save($generation->set((\is_int($g) ? $g : 0) + 1));

        return $this->cache->deleteItems(['market_index', 'market_leads']) && $saved;
    }

    /** @return Index */
    public function build(): array
    {
        return $this->survey($this->tick())[0];
    }

    /** @return array{0:Index,1:Destinations} */
    private function survey(int $tick): array
    {
        $short = $glut = $lines = [];
        $average = new MapAverage();
        $towns = array_column($this->world->region()['settlements'], null, 'id');
        $ports = array_map(static fn (array $s): array => ['id' => $s['id'], 'rank' => $s['rank']], array_values($towns));
        foreach ($this->market->survey($ports) as ['port' => $port, 'commodity' => $id, 'line' => $line, 'basis' => $basis]) {
            $average->add($id, $this->rules->side($port, $id), ['mid' => $this->rules->mid($line, $basis)]);
            $ratio = intdiv(100 * $basis + intdiv($line['target'], 2), $line['target']);
            $pos = $towns[$port]['pos'];
            $lines[$id][] = [$port, $towns[$port]['rank'], $pos['x'], $pos['z'], $line['target'], $line['value'], $line['flow'], $line['swing'], $basis, $line['substituteBp'] ?? null];
            $town = ['port' => $port, 'name' => $towns[$port]['name'], 'x' => $pos['x'], 'z' => $pos['z'], 'commodity' => $id];
            if ($ratio <= self::SHORT) {
                $short[$id][] = [...$town, 'kind' => 'short', 'ratio' => $ratio];
            } elseif ($ratio >= self::GLUT) {
                $glut[$id][] = [...$town, 'kind' => 'glut', 'ratio' => $ratio];
            }
        }
        $goods = [];
        foreach ($average->goods() as $id) {
            $goods[$id] = ['average' => $average->mean($id, 'mid'), 'ports' => $average->ports($id)];
        }
        $notable = [];
        foreach ($short as $list) {
            usort($list, static fn (array $a, array $b): int => [$a['ratio'], $a['port']] <=> [$b['ratio'], $b['port']]);
            array_push($notable, ...array_slice($list, 0, self::KEEP));
        }
        foreach ($glut as $list) {
            usort($list, static fn (array $a, array $b): int => [$b['ratio'], $a['port']] <=> [$a['ratio'], $b['port']]);
            array_push($notable, ...array_slice($list, 0, self::KEEP));
        }

        return [['tick' => $tick, 'goods' => $goods, 'notable' => $notable], ['tick' => $tick, 'goods' => $lines]];
    }

    /**
     * The nearest notable shortages and gluts heard at this port, nearest first.
     *
     * @param Index $index
     *
     * @return list<News>
     */
    public function news(array $index, string $port, int $limit = 4): array
    {
        $here = $this->world->settlement($port);
        if (null === $here) {
            return [];
        }
        $news = [];
        foreach ($index['notable'] as $item) {
            if ($item['port'] !== $port) {
                $km = (int) round(hypot($item['x'] - $here['pos']['x'], $item['z'] - $here['pos']['z']) / 1000);
                $news[] = ['port' => $item['port'], 'name' => $item['name'], 'commodity' => $item['commodity'], 'kind' => $item['kind'], 'km' => $km];
            }
        }
        usort($news, static fn (array $a, array $b): int => [$a['km'], $a['port'], $a['commodity']] <=> [$b['km'], $b['port'], $b['commodity']]);

        return array_slice($news, 0, $limit);
    }
}
