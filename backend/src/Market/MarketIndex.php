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
 * @phpstan-type Notable array{port:string,name:string,x:float,z:float,commodity:string,kind:'short'|'glut',ratio:int}
 * @phpstan-type Index array{tick:int,goods:array<string,array{average:int,ports:int}>,notable:list<Notable>}
 * @phpstan-type News array{port:string,name:string,commodity:string,kind:'short'|'glut',km:int}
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

    private function key(): string
    {
        $tick = $this->rules->tick($this->clock->now()->getTimestamp());

        return 'market_index_'.$this->rules->version($tick).'_'.$tick;
    }

    /** @return Index */
    public function snapshot(): array
    {
        /** @var Index */
        return $this->cache->get($this->key(), fn (): array => $this->build());
    }

    /** Drop this tick's index after an admin edit moved a price inside the tick. */
    public function forget(): void
    {
        $this->cache->delete($this->key());
    }

    /** @return Index */
    public function build(): array
    {
        $sum = $count = $short = $glut = [];
        $towns = array_column($this->world->region()['settlements'], null, 'id');
        $ports = array_map(static fn (array $s): array => ['id' => $s['id'], 'rank' => $s['rank']], array_values($towns));
        foreach ($this->market->survey($ports) as ['port' => $port, 'commodity' => $id, 'line' => $line, 'basis' => $basis]) {
            $sum[$id] = ($sum[$id] ?? 0) + $this->rules->mid($line, $basis);
            $count[$id] = ($count[$id] ?? 0) + 1;
            $ratio = intdiv(100 * $basis + intdiv($line['target'], 2), $line['target']);
            $town = ['port' => $port, 'name' => $towns[$port]['name'], 'x' => $towns[$port]['pos']['x'], 'z' => $towns[$port]['pos']['z'], 'commodity' => $id];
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

        return ['tick' => $this->rules->tick($this->clock->now()->getTimestamp()), 'goods' => $goods, 'notable' => $notable];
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
