<?php

declare(strict_types=1);

namespace App\Movement;

use Symfony\Contracts\Cache\CacheInterface;

/**
 * @phpstan-import-type Vessel from MerchantFleet
 *
 * @phpstan-type Lane array{from:string,to:string,a:string,b:string,outbound:string,inbound:string,line:list<array{int,int,int}>,trip:int,count:int,patrols:list<array{int,int,int}>}
 * @phpstan-type MerchantPlan array{route:int,slot:int,startMs:int,npc?:array{id:int,name:string,hullId:string}}
 */
final class Shipping
{
    public function __construct(private readonly string $sharedDataDir, private readonly CacheInterface $cache, private readonly MerchantFleet $fleet)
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

    /** @return list<Lane> */
    public function catalogue(): array
    {
        $path = $this->sharedDataDir.'/world/mediterranean/shipping.json';

        return $this->cache->get('shipping_catalogue_'.md5($path.filemtime($path)), static function () use ($path) {
            /** @var list<Lane> $lanes */
            $lanes = Json::decode((string) file_get_contents($path))['routes'];

            return $lanes;
        });
    }

    /** @param Lane $lane
     * @param Vessel $ship
     *
     * @return array{x:float,z:float,heading:float,knots:float,destination:string,goods:string,startMs:int}
     */
    public function position(array $lane, array $ship, int $now): array
    {
        if ('Pirates' === $ship['faction']) {
            // Use the original registry slot even after a reassignment. Mirror atlas/traffic.ts.
            $station = intdiv(($ship['id'] - 1) % 128, 4) % count($lane['patrols']);
            [$x, $z, $radius] = $lane['patrols'][$station];
            $period = 1500 * $radius;
            $elapsed = ($now + $ship['phase']) % $period;
            $angle = 2 * M_PI * $elapsed / $period;

            return [
                'x' => $x + $radius * sin($angle), 'z' => $z + $radius * cos($angle),
                'heading' => fmod(90 + rad2deg($angle), 360), 'knots' => 2 * M_PI * $radius * 1943.844 / $period,
                'destination' => 'On patrol', 'goods' => '', 'startMs' => $now - $elapsed,
            ];
        }
        $trip = $lane['trip'];
        $line = $lane['line'];
        $elapsed = ($now + $ship['phase']) % (2 * $trip);
        $back = $elapsed >= $trip;
        $at = min($trip - 25000, $back ? max(0, 2 * $trip - 25000 - $elapsed) : $elapsed);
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
        $sign = $back ? -1 : 1;

        return [
            'x' => $ax + ($bx - $ax) * $f, 'z' => $az + ($bz - $az) * $f,
            'heading' => fmod(360 + rad2deg(atan2(($bx - $ax) * $sign, ($bz - $az) * $sign)), 360),
            'knots' => $elapsed % $trip >= $trip - 25000 ? 0.0 : hypot($bx - $ax, $bz - $az) * 1943.844 / max(1, $end - $t),
            'destination' => $back ? $lane['from'] : $lane['to'], 'goods' => $back ? $lane['inbound'] : $lane['outbound'], 'startMs' => $now - $elapsed,
        ];
    }

    /** Each slot repeats a round trip, including 25 seconds to unload at either end.
     * @return list<MerchantPlan>
     */
    public function nearby(Pose $pose, int $now): array
    {
        return array_column($this->nearbyFleet($pose, $now), 'plan');
    }

    /**
     * The same ten ships as the roster, with the lane and timing needed to sweep a movement plan.
     *
     * @return list<array{range:float,plan:MerchantPlan,lane:Lane,ship:Vessel}>
     */
    public function nearbyFleet(Pose $pose, int $now): array
    {
        $x = (int) floor($pose->x / 5000);
        $z = (int) floor($pose->z / 5000);
        $ships = [];
        $lanes = $this->routes($x.','.$z, $x, $z);
        foreach ($this->fleet->schedule($lanes) as $ship) {
            $pos = $this->position($lanes[$ship['route']], $ship, $now);
            $range = hypot($pos['x'] - $pose->x, $pos['z'] - $pose->z);
            if ($range <= 3200) {
                $plan = ['route' => $ship['route'], 'slot' => $ship['slot'], 'startMs' => $pos['startMs']];
                if ($ship['revision']) {
                    $plan['npc'] = ['id' => $ship['id'], 'name' => $ship['name'], 'hullId' => $ship['hullId']];
                }
                $ships[] = ['range' => $range, 'plan' => $plan, 'lane' => $lanes[$ship['route']], 'ship' => $ship];
            }
        }
        usort($ships, static fn (array $a, array $b): int => $a['range'] <=> $b['range']);

        return array_slice($ships, 0, 10);
    }

    /** One carrier in four trades at the public stalls. Count calls directly, even after an idle period.
     * @return array<string,int>
     */
    public function flow(string $port, int $since, int $now): array
    {
        return $this->flows([$port], $since, $now)[$port];
    }

    /**
     * Query the fleet once, even when both ends of a shipping lane are on the page.
     *
     * @param list<string> $ports
     *
     * @return array<string,array<string,int>>
     */
    public function flows(array $ports, int $since, int $now): array
    {
        $flows = array_fill_keys($ports, []);
        $lanes = [];
        foreach ($ports as $port) {
            $lanes += $this->routes($port);
        }
        foreach ($this->fleet->schedule($lanes, $since) as $ship) {
            $start = max($since, $ship['fromMs']);
            $stop = min($now, $ship['toMs']);
            if (!$ship['trades'] || $stop <= $start) {
                continue;
            }
            $lane = $lanes[$ship['route']];
            $trip = $lane['trip'];
            $cycle = 2 * $trip;
            foreach ([$lane['a'], $lane['b']] as $port) {
                if (!isset($flows[$port])) {
                    continue;
                }
                $home = $lane['a'] === $port;
                $offset = $ship['phase'] - ($home ? 0 : $trip);
                foreach ([[$home ? $lane['outbound'] : $lane['inbound'], 0, -1], [$home ? $lane['inbound'] : $lane['outbound'], 25000, 1]] as [$goods,$lead,$units]) {
                    $calls = intdiv($stop + $offset + $lead, $cycle) - intdiv($start + $offset + $lead, $cycle);
                    $flows[$port][$goods] = ($flows[$port][$goods] ?? 0) + $units * $calls;
                }
            }
        }

        return $flows;
    }
}
