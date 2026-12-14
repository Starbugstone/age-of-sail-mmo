<?php

declare(strict_types=1);

namespace App\Movement;

use Symfony\Contracts\Cache\CacheInterface;

/**
 * @phpstan-type Lane array{a:string,b:string,outbound:string,inbound:string,line:list<array{int,int,int}>,trip:int,count:int}
 * @phpstan-type MerchantPlan array{route:int,slot:int,startMs:int}
 */
final class Shipping
{
    public function __construct(private readonly string $sharedDataDir, private readonly CacheInterface $cache)
    {
    }

    /** @return array<int,Lane> */
    private function routes(string $key, ?int $x = null, ?int $z = null): array
    {
        $path = $this->sharedDataDir.'/world/mediterranean/shipping.json';

        return $this->cache->get('shipping_'.md5($path.filemtime($path).$key), static function () use ($path, $key, $x, $z) {
            /** @var array{routes:list<Lane>,calls:array<string,list<int>>,tiles:array<string,list<int>>} $data */
            $data = Json::decode((string) file_get_contents($path));
            $ids = $data['calls'][$key] ?? [];
            if (null !== $x && null !== $z) {
                for ($i = $x - 1; $i <= $x + 1; ++$i) {
                    for ($j = $z - 1; $j <= $z + 1; ++$j) {
                        array_push($ids, ...($data['tiles'][$i.','.$j] ?? []));
                    }
                }
            }

            return array_intersect_key($data['routes'], array_flip($ids));
        });
    }

    /** @param Lane $lane */
    private static function offset(int $id, array $lane, int $slot): int
    {
        return intdiv(2 * $lane['trip'] * $slot, $lane['count']) + $id * 7919;
    }

    /** Each slot repeats a round trip, including 25 seconds to unload at either end.
     * @return list<MerchantPlan>
     */
    public function nearby(Pose $pose, int $now): array
    {
        $x = (int) floor($pose->x / 5000);
        $z = (int) floor($pose->z / 5000);
        $ships = [];
        foreach ($this->routes($x.','.$z, $x, $z) as $id => $lane) {
            $trip = $lane['trip'];
            $line = $lane['line'];
            for ($slot = 0; $slot < $lane['count']; ++$slot) {
                $elapsed = ($now + self::offset($id, $lane, $slot)) % (2 * $trip);
                $at = min($trip - 25000, $elapsed < $trip ? $elapsed : max(0, 2 * $trip - 25000 - $elapsed));
                $lo = 0;
                $hi = count($line) - 1;
                while ($hi - $lo > 1) {
                    $mid = intdiv($lo + $hi, 2);
                    if ($line[$mid][2] <= $at) {
                        $lo = $mid;
                    } else {
                        $hi = $mid;
                    }
                }
                [$ax,$az,$t] = $line[$lo];
                [$bx,$bz,$end] = $line[$hi];
                $f = ($at - $t) / max(1, $end - $t);
                $range = hypot($ax + ($bx - $ax) * $f - $pose->x, $az + ($bz - $az) * $f - $pose->z);
                if ($range <= 3200) {
                    $ships[] = ['range' => $range, 'plan' => ['route' => $id, 'slot' => $slot, 'startMs' => $now - $elapsed]];
                }
            }
        }
        usort($ships, static fn (array $a, array $b): int => $a['range'] <=> $b['range']);

        return array_column(array_slice($ships, 0, 10), 'plan');
    }

    /** One carrier in four trades at the public stalls. Count calls directly, even after an idle period.
     * @return array<string,int>
     */
    public function flow(string $port, int $since, int $now): array
    {
        $flow = [];
        foreach ($this->routes($port) as $id => $lane) {
            $trip = $lane['trip'];
            $cycle = 2 * $trip;
            $home = $lane['a'] === $port;
            for ($slot = 0; $slot < $lane['count']; $slot += 4) {
                $offset = self::offset($id, $lane, $slot) - ($home ? 0 : $trip);
                foreach ([[$home ? $lane['outbound'] : $lane['inbound'], 0, -1], [$home ? $lane['inbound'] : $lane['outbound'], 25000, 1]] as [$goods,$lead,$units]) {
                    $calls = intdiv($now + $offset + $lead, $cycle) - intdiv($since + $offset + $lead, $cycle);
                    $flow[$goods] = ($flow[$goods] ?? 0) + $units * $calls;
                }
            }
        }

        return $flow;
    }
}
