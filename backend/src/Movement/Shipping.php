<?php

declare(strict_types=1);

namespace App\Movement;

use App\World\SharedData;
use Symfony\Contracts\Cache\CacheInterface;

/**
 * @phpstan-import-type Vessel from MerchantFleet
 * @phpstan-import-type Stream from \App\Market\MerchantSupply
 *
 * @phpstan-type Contact array{observer:Pose,range:float,plan:MerchantPlan,lane:Lane,ship:Vessel}
 * @phpstan-type Stop array{port:string,name:string,goods:string,dwellMs:int,departMs:int}
 * @phpstan-type Lane array{name?:string,stops?:list<Stop>,tier?:string,hullId?:string,role?:string,register?:array{seed:int,home:string},from:string,to:string,a:string,b:string,outbound:string,inbound:string,line:list<array{int,int,int}>,trip:int,count:int,patrols:list<array{int,int,int}>}
 * @phpstan-type MerchantPlan array{route:int,slot:int,startMs:int,sampleMs?:int,pace?:int,departedAt?:int,npc?:array{id:int,name:string,hullId:string}}
 */
final class Shipping
{
    /** @var array{routes:list<Lane>,calls:array<string,list<int>>,tiles:array<string,list<int>>}|null */
    private ?array $index = null;

    public function __construct(private readonly string $sharedDataDir, private readonly CacheInterface $cache, private readonly MerchantFleet $fleet, private readonly ?FleetArchive $archive = null)
    {
    }

    /** @return array<int,Lane> */
    private function routes(string $key, ?int $x = null, ?int $z = null): array
    {
        $path = $this->sharedDataDir.'/world/mediterranean/shipping.json';

        return $this->cache->get('shipping_'.md5($path.filemtime($path).$key), function () use ($path, $key, $x, $z) {
            /** @var array{routes:list<Lane>,calls:array<string,list<int>>,tiles:array<string,list<int>>} $data */
            $data = $this->index ?? SharedData::json($path);
            $this->index = $data;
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

    /** @return array<int,Lane> */
    public function callingAt(string $port): array
    {
        return $this->routes($port);
    }

    /** @return list<Lane> */
    public function catalogue(): array
    {
        $path = $this->sharedDataDir.'/world/mediterranean/shipping.json';

        return $this->cache->get('shipping_catalogue_'.md5($path.filemtime($path)), static function () use ($path) {
            /** @var list<Lane> $lanes */
            $lanes = SharedData::json($path)['routes'];

            return $lanes;
        });
    }

    /** @param Lane $lane
     * @return list<Stop>
     */
    public static function stops(array $lane): array
    {
        return $lane['stops'] ?? [
            ['port' => $lane['a'], 'name' => $lane['from'], 'goods' => $lane['outbound'], 'departMs' => 0, 'dwellMs' => 25000],
            ['port' => $lane['b'], 'name' => $lane['to'], 'goods' => $lane['inbound'], 'departMs' => $lane['trip'], 'dwellMs' => 25000],
        ];
    }

    /** @param list<Stop> $stops
     */
    public static function leg(array $stops, int $elapsed): int
    {
        $i = 0;
        while (isset($stops[$i + 1]) && $stops[$i + 1]['departMs'] <= $elapsed) {
            ++$i;
        }

        return $i;
    }

    /**
     * Milliseconds a merchant has sailed on its passage. A plan with a pace counts from its weather
     * publication, as passage() in atlas/traffic.ts does.
     *
     * @param array{startMs:int,sampleMs?:int,pace?:int,...} $plan
     */
    public static function sailed(array $plan, int $now): int
    {
        $sample = $plan['sampleMs'] ?? $now;

        return max(0, $sample - $plan['startMs'] + (int) floor(($now - $sample) * ($plan['pace'] ?? 100) / 100));
    }

    /** @param list<int> $routes */
    public function prepare(array $routes, int $now): void
    {
        $this->archive?->load($routes, $now);
    }

    /** @param list<int> $routes
     * @return array<string,PassageClock>
     */
    public function clocks(array $routes, int $from, int $to): array
    {
        return $this->archive?->history($routes, $from, $to) ?? [];
    }

    /** @param Lane $lane
     * @param Vessel $ship
     *
     * @return array{x:float,z:float,heading:float,knots:float,destination:string,goods:string,startMs:int,sampleMs?:int,pace?:int,departedAt?:int}
     */
    public function position(array $lane, array $ship, int $now): array
    {
        [$at, $frame] = $this->archive?->frame($ship['route']) ?? [0, []];
        $state = $frame[$ship['id']] ?? null;
        if (!$state || $state[3] !== $ship['revision']) {
            return self::pose($lane, $ship, $now);
        }
        [$progress, $pace, $departure] = FleetWeather::sample($lane, $ship, $now, $at, $state);
        $pose = self::pose($lane, $ship, $progress);
        // Tie the passage to the published state, not to this read: it then stays the same from
        // poll to poll until the next publication, and gives the same place at every instant.
        $sample = $now < $at ? $now : ($now - $at < PassageClock::VALID_MS ? $at : $at + PassageClock::VALID_MS);
        $pose['startMs'] += $sample - ($now < $at ? $progress : $state[0] + PassageClock::advance($sample - $at, $state[1]));
        $pose['knots'] *= $pace / 100;

        return $pose + ['sampleMs' => $sample, 'pace' => $pace, 'departedAt' => $departure];
    }

    /** @param Lane $lane
     * @param Vessel $ship
     *
     * @return array{x:float,z:float,heading:float,knots:float,destination:string,goods:string,startMs:int}
     */
    public static function pose(array $lane, array $ship, int $now): array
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
        if (isset($lane['stops'])) {
            $at = $elapsed;
            $back = false;
            $stops = $lane['stops'];
            $leg = self::leg($stops, $elapsed);
            $destination = $stops[$leg + 1]['name'] ?? $lane['from'];
            $goods = $stops[$leg]['goods'];
        }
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
            'knots' => !isset($lane['stops']) && $elapsed % $trip >= $trip - 25000 ? 0.0 : hypot($bx - $ax, $bz - $az) * 1943.844 / max(1, $end - $t),
            'destination' => $destination ?? ($back ? $lane['from'] : $lane['to']), 'goods' => $goods ?? ($back ? $lane['inbound'] : $lane['outbound']), 'startMs' => $now - $elapsed,
        ];
    }

    /** Each slot repeats a complete cycle, including time at the quays.
     * @return list<MerchantPlan>
     */
    public function nearby(Pose $pose, int $now): array
    {
        return array_column($this->nearbyFleet($pose, $now), 'plan');
    }

    /**
     * The ten roster ships with lane and timing. Offline safety needs all local rivals before the cap.
     *
     * @param-out float $nearest metres to the nearest ship, in range or not
     *
     * @return list<Contact>
     */
    public function nearbyFleet(Pose $pose, int $now, bool $all = false, ?float &$nearest = null): array
    {
        $nearest = \INF;
        $x = (int) floor($pose->x / 5000);
        $z = (int) floor($pose->z / 5000);
        $ships = [];
        $lanes = $this->routes($x.','.$z, $x, $z);
        $this->prepare(array_keys($lanes), $now);
        foreach ($this->fleet->schedule($lanes) as $ship) {
            $pos = $this->position($lanes[$ship['route']], $ship, $now);
            if ('Pirates' === $ship['faction'] && 0 === ($pos['pace'] ?? 100)) {
                continue;
            }
            $range = hypot($pos['x'] - $pose->x, $pos['z'] - $pose->z);
            $nearest = min($nearest, $range);
            if ($range <= 3200) {
                $plan = ['route' => $ship['route'], 'slot' => $ship['slot'], 'startMs' => $pos['startMs']];
                if (isset($pos['pace'], $pos['sampleMs'], $pos['departedAt'])) {
                    $plan += ['sampleMs' => $pos['sampleMs'], 'pace' => $pos['pace'], 'departedAt' => $pos['departedAt']];
                }
                if ($ship['revision']) {
                    $plan['npc'] = ['id' => $ship['id'], 'name' => $ship['name'], 'hullId' => $ship['hullId']];
                }
                $ships[] = ['observer' => $pose, 'range' => $range, 'plan' => $plan, 'lane' => $lanes[$ship['route']], 'ship' => $ship];
            }
        }
        usort($ships, static fn (array $a, array $b): int => $a['range'] <=> $b['range']);

        return $all ? $ships : array_slice($ships, 0, 10);
    }

    /**
     * The trading calls that touch these ports' goods from `since` on, as streams for
     * MerchantSupply: one carrier in four trades at the public stalls (plus admin-assigned ships
     * whose trades flag is set). Each stop lands the previous cargo at the beginning of
     * its dwell and takes its own cargo on departure. Call kinds are twice the stop index for
     * departures and one more for arrivals, preserving the original shuttle hashes.
     * Null ports means every lane on the map (the map-wide price survey). One fleet query.
     *
     * @param list<string>|null $ports
     *
     * @return array<string,array<string,list<Stream>>> port → good → streams
     */
    public function streams(?array $ports, int $since, ?int $now = null): array
    {
        if (null === $ports) {
            $lanes = $this->catalogue();
        } else {
            $lanes = [];
            foreach ($ports as $port) {
                $lanes += $this->routes($port);
            }
        }
        $wanted = null === $ports ? null : array_flip($ports);
        $streams = [];
        $clocks = null === $now ? [] : $this->clocks(array_keys($lanes), $since, $now);
        foreach ($this->fleet->schedule($lanes, $since) as $ship) {
            if (!$ship['trades'] || $ship['toMs'] <= $since) {
                continue;
            }
            $route = $ship['route'];
            $lane = $lanes[$route];
            $clock = $clocks[$ship['id'].'/'.$ship['revision']] ?? null;
            $trip = $lane['trip'];
            $phase = $ship['phase'];
            $stops = self::stops($lane);
            foreach ($stops as $i => $stop) {
                $port = $stop['port'];
                if (null === $wanted || isset($wanted[$port])) {
                    $offset = $phase - $stop['departMs'];
                    $incoming = $stops[$i - 1] ?? $stops[count($stops) - 1];
                    $streams[$port][$stop['goods']][] = [$ship['id'], 2 * $i, $offset, 2 * $trip, -1, $ship['fromMs'], $ship['toMs'], $route, $clock];
                    $streams[$port][$incoming['goods']][] = [$ship['id'], 2 * $i + 1, $offset + $stop['dwellMs'], 2 * $trip, 1, $ship['fromMs'], $ship['toMs'], $route, $clock];
                }
            }
        }

        return $streams;
    }
}
