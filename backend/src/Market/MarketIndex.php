<?php

declare(strict_types=1);

namespace App\Market;

use App\World\WorldMap;
use Psr\Clock\ClockInterface;
use Symfony\Contracts\Cache\CacheInterface;

/**
 * The map-wide price index: for each good, the average of the posted mid price over every town
 * that trades it, plus the towns whose pricing stock sits furthest from its reserve. Prices move
 * with every order, but the index is a half-hourly snapshot: one survey per tick serves every
 * board (cached; cron warms it and an admin market edit drops it). The survey reads port_stock
 * once, outside any lock.
 *
 * The same pass keeps, under its own cache key, every listed line by good with its town's rank,
 * position and pricing stock: the destinations trade leads price against (docs/economy.md#trade-leads).
 * Each is a packed tuple [port, rank, x, z, target, value, flow, swing, basis], about half the size
 * of keyed arrays (about 0.8 MB serialized for the 6,840 lines of the 2026-12 map). Either cache
 * missing builds both from one survey, so a tick is surveyed once.
 *
 * @phpstan-type Notable array{port:string,name:string,x:float,z:float,commodity:string,kind:'short'|'glut',ratio:int}
 * @phpstan-type Index array{tick:int,goods:array<string,array{average:int,ports:int}>,notable:list<Notable>}
 * @phpstan-type News array{port:string,name:string,commodity:string,kind:'short'|'glut',km:int}
 * @phpstan-type Destination array{0:string,1:int,2:float,3:float,4:int,5:int,6:int,7:int,8:int}
 * @phpstan-type Destinations array{tick:int,goods:array<string,list<Destination>>}
 */
final class MarketIndex
{
    /** Pricing stock at or below this share of the reserve reads as a shortage, at or above GLUT as a glut. */
    public const SHORT = 75;
    public const GLUT = 125;
    /** Towns kept per good and kind, most extreme first. */
    private const KEEP = 4;

    public function __construct(private readonly PortMarket $market, private readonly MarketRules $rules, private readonly WorldMap $world, private readonly ClockInterface $clock, private readonly CacheInterface $cache)
    {
    }

    private function tick(): int
    {
        return $this->rules->tick($this->clock->now()->getTimestamp());
    }

    /** @param 'index'|'leads' $kind */
    private function key(string $kind, int $tick): string
    {
        return 'market_'.$kind.'_'.$this->rules->version($tick).'_'.$tick;
    }

    /** @return Index */
    public function snapshot(): array
    {
        $tick = $this->tick();

        /** @var Index */
        return $this->cache->get($this->key('index', $tick), function () use ($tick): array {
            [$index, $destinations] = $this->survey($tick);
            $this->cache->get($this->key('leads', $tick), static fn (): array => $destinations);

            return $index;
        });
    }

    /**
     * This tick's listed lines by good, for trade leads.
     *
     * @return Destinations
     */
    public function destinations(): array
    {
        $tick = $this->tick();

        /** @var Destinations */
        return $this->cache->get($this->key('leads', $tick), function () use ($tick): array {
            [$index, $destinations] = $this->survey($tick);
            $this->cache->get($this->key('index', $tick), static fn (): array => $index);

            return $destinations;
        });
    }

    /** Drop this tick's survey after an admin edit moved a price inside the tick. */
    public function forget(): void
    {
        $tick = $this->tick();
        $this->cache->delete($this->key('index', $tick));
        $this->cache->delete($this->key('leads', $tick));
    }

    /** @return Index */
    public function build(): array
    {
        return $this->survey($this->tick())[0];
    }

    /** @return array{0:Index,1:Destinations} */
    private function survey(int $tick): array
    {
        $sum = $count = $short = $glut = $lines = [];
        $towns = array_column($this->world->region()['settlements'], null, 'id');
        $ports = array_map(static fn (array $s): array => ['id' => $s['id'], 'rank' => $s['rank']], array_values($towns));
        foreach ($this->market->survey($ports) as ['port' => $port, 'commodity' => $id, 'line' => $line, 'basis' => $basis]) {
            $sum[$id] = ($sum[$id] ?? 0) + $this->rules->mid($line, $basis);
            $count[$id] = ($count[$id] ?? 0) + 1;
            $ratio = intdiv(100 * $basis + intdiv($line['target'], 2), $line['target']);
            $pos = $towns[$port]['pos'];
            $lines[$id][] = [$port, $towns[$port]['rank'], $pos['x'], $pos['z'], $line['target'], $line['value'], $line['flow'], $line['swing'], $basis];
            $town = ['port' => $port, 'name' => $towns[$port]['name'], 'x' => $pos['x'], 'z' => $pos['z'], 'commodity' => $id];
            if ($ratio <= self::SHORT) {
                $short[$id][] = [...$town, 'kind' => 'short', 'ratio' => $ratio];
            } elseif ($ratio >= self::GLUT) {
                $glut[$id][] = [...$town, 'kind' => 'glut', 'ratio' => $ratio];
            }
        }
        $goods = [];
        foreach ($sum as $id => $total) {
            $goods[$id] = ['average' => intdiv(2 * $total + $count[$id], 2 * $count[$id]), 'ports' => $count[$id]];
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
