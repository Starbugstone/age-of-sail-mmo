<?php

declare(strict_types=1);

namespace EconomyTrial;

use App\Market\MarketRules;
use App\Market\SupplyWeather;
use App\Movement\FleetWeather;
use App\Movement\Hull;
use App\Movement\MerchantFleet;
use App\Movement\MovementData;
use App\Movement\PassageClock;
use App\Movement\Pose;
use App\Movement\Sailing;
use App\Movement\Shipping;
use App\Movement\VoyagePilot;
use App\Movement\Wind;
use App\Weather\RegionCatalogue;
use App\Weather\WeatherRegions;
use Doctrine\DBAL\Connection;
use Symfony\Component\Cache\Adapter\ArrayAdapter;

/** Only the built-in NPC fleet. No kernel, game connection, external forecast or wall clock. */
final class Sea
{
    public readonly MarketRules $rules;
    public readonly Hull $hull;
    public readonly array $towns;
    public readonly array $routes;
    public readonly int $start;
    public readonly int $end;
    public readonly int $step;
    private readonly MovementData $data;
    private readonly VoyagePilot $pilot;
    private readonly RegionCatalogue $chart;
    private readonly array $boats;
    private array $streams;
    private array $forecasts = [];

    public function __construct(string $dir, array $routeIds, int $days)
    {
        $this->rules = new MarketRules($dir);
        $this->data = new MovementData($dir);
        $this->hull = $this->data->hull('hero-merchant');
        $this->pilot = new VoyagePilot($this->data);
        $this->chart = (new WeatherRegions($dir))->catalogue();
        $this->start = strtotime('2026-12-15 00:00:00 UTC') * 1000;
        $this->end = $this->start + $days * 86400000;
        $this->step = $this->rules->tickStartMs(1);

        $db = new class extends Connection {
            public function __construct()
            {
            }

            public function fetchAllAssociative(string $query, array $params = [], array $types = []): array
            {
                if (!str_contains($query, 'FROM merchant_assignment')) {
                    throw new \LogicException('The trial cannot query a game database.');
                }

                return [];
            }
        };
        $fleet = new MerchantFleet($dir, $db);
        $shipping = new Shipping($dir, new ArrayAdapter(), $fleet);
        $read = static fn ($file) => json_decode(file_get_contents("$dir/world/mediterranean/$file.json"), true, flags: JSON_THROW_ON_ERROR);
        $this->boats = $read('fishing-boats');
        $catalogue = $shipping->catalogue();
        $this->routes = array_intersect_key($catalogue, array_flip($routeIds));
        $ports = [];
        foreach ($this->routes as $route) {
            $ports[$route['a']] = $ports[$route['b']] = true;
        }
        $this->towns = array_intersect_key(array_column($read('atlas')['towns'], null, 'id'), $ports);
        foreach ($this->towns as $port => $town) {
            $cell = $this->cell($town['approach']['x'], $town['approach']['z']);
            $this->forecasts[$port] = function (int $at) use ($cell): int {
                [$speed] = trialWind($cell, $at);

                return SupplyWeather::pace($this->chart->rules->seaStateFor($speed)->value, $speed);
            };
        }

        // Include passing carriers on every lane serving the selected markets.
        $from = $this->start - $this->rules->merchantWindowMs();
        $this->streams = $shipping->streams(array_keys($ports), $from);
        $times = range($from, $this->end, $this->step);
        $clocks = [];
        foreach ($this->streams as &$market) {
            foreach ($market as &$calls) {
                foreach ($calls as &$call) {
                    $id = $call[0];
                    $route = $call[7];
                    if (!isset($clocks[$id])) {
                        $lane = $catalogue[$route];
                        $ship = $fleet->generated($route, ($id - 1) % 128, $lane);
                        $progress = $from;
                        $frames = [];
                        foreach ($times as $time) {
                            $p = Shipping::pose($lane, $ship, $progress);
                            [$speed, $bearing] = trialWind($this->cell($p['x'], $p['z']), $time);
                            $sea = $this->chart->rules->seaStateFor($speed)->value;
                            $rate = FleetWeather::pace($sea, $bearing, $speed, $p['heading']);
                            $frames[] = pack('JC', $progress, $rate);
                            $progress += PassageClock::advance($this->step, $rate);
                        }
                        $clocks[$id] = new PassageClock($times, $frames);
                    }
                    $call[8] = $clocks[$id];
                }
            }
        }
    }

    private function cell(float $x, float $z): string
    {
        return $this->chart->regionForScene('sea:mediterranean', $x, $z);
    }

    /** Reuse regional lines and commercial calls across all counterfactuals at one bell. */
    public function frame(string $port, int $at): array
    {
        $rank = $this->towns[$port]['rank'];
        $tick = $this->rules->tick(intdiv($at, 1000));
        $lines = $this->rules->lines($port, $rank, $tick);
        $merchant = [];
        foreach ($lines as $id => $line) {
            $merchant[$id] = $this->rules->merchant($line, $this->streams[$port][$id] ?? [], $at);
        }

        return compact('port', 'rank', 'tick', 'lines', 'merchant') + ['weather' => $this->forecasts[$port]];
    }

    /** Approximate time on a surveyed path. Re-evaluate the server pilot on each
     * segment and at every bell, including any front that passed during the leg. */
    public function arrive(array $path, int $at, int $kg): int
    {
        $load = $kg / $this->hull->cargoCapacityKg;
        [$x, $z] = $path[0];
        $scale = $this->data->voyage()->groundScale;
        foreach (array_slice($path, 1) as [$toX, $toZ]) {
            $remaining = hypot($toX - $x, $toZ - $z);
            $heading = atan2($toX - $x, $toZ - $z);
            while ($remaining > 0) {
                $next = (intdiv($at, $this->step) + 1) * $this->step;
                [$speed, $bearing] = trialWind($this->cell($x, $z), $at);
                $state = $this->chart->rules->seaStateFor($speed)->value;
                $wind = new Wind(0, $bearing, $speed / Sailing::MS_PER_KNOT, $state, $next);
                $v = $scale * $this->pilot->passage($this->hull, $load, $wind, 'full', $heading, $remaining)['speed'];
                $ms = (int) ceil(1000 * $remaining / $v);
                if ($at + $ms <= $next) {
                    $at += $ms;
                    break;
                }
                $sailed = ($next - $at) * $v / 1000;
                $x += sin($heading) * $sailed;
                $z += cos($heading) * $sailed;
                $remaining -= $sailed;
                $at = $next;
            }
            [$x, $z] = [$toX, $toZ];
        }

        return $at;
    }

    /** Four full casts at one surveyed coastal reef. Recheck the mark across UTC midnight. */
    public function fish(string $port, int $at): array
    {
        $paths = $this->boats[$port]['paths'];
        $path = $paths[intdiv($at, 86400000) % count($paths)];
        [$x, $z] = $path[array_key_last($path)];
        $pose = new Pose($x, $z, 0, 0);
        $cast = $this->arrive($path, $at, 0);
        $config = $this->data->fishing();
        $soak = $config['maxCastSec'] * 1000;
        $units = 0;
        for ($i = 0; $i < 4; ++$i) {
            $ground = $this->data->fishingGroundAt($pose, $port, $cast);
            if (!$ground || $ground['id'] !== 'coastal:'.$port) {
                break;
            }
            $units += $this->data->catchUnits($ground, $soak, $this->data->feedingBout($ground, $cast));
            $cast += $soak + ($i < 3 ? 1000 * $config['cooldownSec'] : 0);
        }
        $kg = $units * $this->rules->unitMassKg('fresh-fish');

        return [$this->arrive(array_reverse($path), $cast, $kg), $units];
    }
}
