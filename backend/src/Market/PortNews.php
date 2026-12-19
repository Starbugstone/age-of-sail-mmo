<?php

declare(strict_types=1);

namespace App\Market;

use App\Movement\MerchantFleet;
use App\Movement\PassageClock;
use App\Movement\Shipping;
use App\Weather\WeatherAttribution;
use App\Weather\WeatherRegions;
use App\Weather\WeatherStore;
use App\World\WorldMap;
use Doctrine\DBAL\ArrayParameterType;
use Doctrine\DBAL\Connection;

/**
 * A verified shore visit can reveal local NPC traffic, public weather and dated
 * relief at a known port. It never grants a quote or consults a player's course.
 *
 * @phpstan-import-type Settlement from WorldMap
 * @phpstan-import-type Vessel from MerchantFleet
 * @phpstan-import-type Lane from Shipping
 *
 * @phpstan-type Cargo array{ship:string,good:string,dueAt:int,ordinaryDueAt:int,held:bool}
 * @phpstan-type Warning array{port:string,observedAt:int,attribution:array{text:string,licence:string,licenceUrl:string}|null}
 * @phpstan-type Relief array{port:string,good:string,observedAt:int}
 * @phpstan-type Bulletin array{port:string,issuedAt:int,arrivals:list<Cargo>,overdue:Cargo|null,storms:list<Warning>,relief:list<Relief>}
 */
final class PortNews
{
    /** @var array{hours:int,lateMinutes:int,deliveries:int,alerts:int,reliefHours:int,recoveries:int} */
    private readonly array $traffic;
    private readonly int $radius;
    private readonly int $limit;

    public function __construct(
        string $sharedDataDir,
        private readonly WorldMap $world,
        private readonly Shipping $shipping,
        private readonly MerchantFleet $fleet,
        private readonly MarketRules $rules,
        private readonly WeatherRegions $regions,
        private readonly WeatherStore $weather,
        private readonly Connection $db,
    ) {
        $config = json_decode((string) file_get_contents($sharedDataDir.'/economy/rumours.json'), true, 8, JSON_THROW_ON_ERROR);
        $this->traffic = $config['traffic'];
        $this->radius = $config['radiusKm'] * 1000;
        $this->limit = $config['food']['maxPorts'];
    }

    /** @return Bulletin */
    public function issue(string $port, int $account, int $now): array
    {
        $towns = $this->world->settlements();
        $home = $towns[$port] ?? throw new MarketRefusal('port_unknown', 'Unknown port.');
        $lanes = $this->shipping->callingAt($port);
        $span = $this->traffic['hours'] * 3600000;
        $clocks = $this->shipping->clocks(array_keys($lanes), $now - $span, $now);
        $listed = $this->rules->calmLines($port, $home['rank']);
        $next = [];
        $late = null;
        foreach ($this->fleet->schedule($lanes, $now) as $ship) {
            $clock = $clocks[$ship['id'].'/'.$ship['revision']] ?? null;
            $cargo = self::inbound($port, $lanes[$ship['route']], $ship, $clock, $now, $span);
            if (!$cargo || !isset($listed[$cargo['good']])) {
                continue;
            }
            $good = $cargo['good'];
            if (!$cargo['held'] && $cargo['dueAt'] < ($next[$good]['dueAt'] ?? PHP_INT_MAX)) {
                $next[$good] = $cargo;
            }
            if ($cargo['ordinaryDueAt'] <= $now - $this->traffic['lateMinutes'] * 60000 && $cargo['ordinaryDueAt'] < ($late['ordinaryDueAt'] ?? PHP_INT_MAX)) {
                $late = $cargo;
            }
        }
        usort($next, static fn (array $a, array $b) => $a['dueAt'] <=> $b['dueAt']);
        $range = [];
        foreach ($towns as $id => $town) {
            $distance = hypot($town['pos']['x'] - $home['pos']['x'], $town['pos']['z'] - $home['pos']['z']);
            if ($distance <= $this->radius) {
                $range[$id] = $distance;
            }
        }
        asort($range);
        $nearby = array_keys(array_slice($range, 0, $this->limit, true));

        return [
            'port' => $port, 'issuedAt' => $now,
            'arrivals' => array_slice($next, 0, $this->traffic['deliveries']),
            'overdue' => $late,
            'storms' => $this->storms($towns, $nearby, $now),
            'relief' => $this->relief($nearby, $port, $account, $now),
        ];
    }

    /**
     * Compare only progress on the current leg with ordinary sailing over the
     * lookback. An old delay on another leg cannot make the ship overdue here.
     *
     * @param Lane   $lane
     * @param Vessel $ship
     *
     * @return Cargo|null
     */
    public static function inbound(string $port, array $lane, array $ship, ?PassageClock $clock, int $now, int $span): ?array
    {
        if (!$ship['trades'] || $ship['fromMs'] > $now || $ship['toMs'] <= $now) {
            return null;
        }
        $progress = $clock?->at($now) ?? $now;
        $cycle = 2 * $lane['trip'];
        $elapsed = ($progress + $ship['phase']) % $cycle;
        $stops = Shipping::stops($lane);
        $i = Shipping::leg($stops, $elapsed);
        $destination = $stops[$i + 1] ?? $stops[0];
        if ($destination['port'] !== $port) {
            return null;
        }
        $start = $progress - $elapsed;
        $mark = $start + ($stops[$i + 1]['departMs'] ?? $cycle) - $destination['dwellMs'];
        $due = $clock?->crossing($mark) ?? $mark;
        if ($progress >= $mark || $due > min($ship['toMs'], $now + $span)) {
            return null;
        }
        $since = max($now - $span, $ship['fromMs']);
        $origin = $start + $stops[$i]['departMs'];
        if ($origin > ($clock?->at($since) ?? $since)) {
            $since = $clock?->crossing($origin) ?? $origin;
        }
        $ordinary = $since + $mark - ($clock?->at($since) ?? $since);

        return ['ship' => $ship['name'], 'good' => $stops[$i]['goods'], 'dueAt' => $due,
            'ordinaryDueAt' => $ordinary, 'held' => $clock && $clock->at($now + 1000) === $progress];
    }

    /** @param array<string,Settlement> $towns
     * @param list<string> $nearby
     *
     * @return list<Warning>
     */
    private function storms(array $towns, array $nearby, int $now): array
    {
        $cells = [];
        $chart = $this->regions->catalogue();
        foreach ($nearby as $id) {
            $at = $towns[$id]['harbour'];
            $cell = $chart->regionForScene('sea:mediterranean', $at['x'], $at['z']);
            $cells[$cell] ??= $id;
            if (6 === count($cells)) {
                break;
            }
        }
        $samples = $this->weather->neighbourhood(array_keys($cells), $now);
        $warnings = [];
        foreach ($cells as $cell => $town) {
            $sample = $samples[$cell][0] ?? null;
            if (!$sample || 'storm' !== $sample['sea_state'] || $sample['stale'] || 'fallback' === $sample['source'] || $now - $sample['effective_at_ms'] >= PassageClock::VALID_MS) {
                continue;
            }
            $warnings[] = ['port' => $town, 'observedAt' => $sample['effective_at_ms'], 'attribution' => WeatherAttribution::forSource($sample['source'])];
        }

        return array_slice($warnings, 0, $this->traffic['alerts']);
    }

    /** @param list<string> $nearby
     * @return list<Relief>
     */
    private function relief(array $nearby, string $port, int $account, int $now): array
    {
        $news = [];
        foreach ($this->db->iterateAssociative(
            'SELECT s.settlement_id, s.commodity_id, s.relief_at_ms FROM port_stock s
             WHERE s.settlement_id IN (?) AND s.commodity_id IN (?)
             AND s.relief_at_ms > ? AND s.relief_at_ms <= ?
             AND (s.settlement_id = ? OR EXISTS (SELECT 1 FROM market_book_entry b
                 WHERE b.account_id = ? AND b.port_id = BINARY s.settlement_id))
             ORDER BY s.relief_at_ms DESC, s.settlement_id, s.commodity_id',
            [$nearby, FoodStores::IDS, $now - $this->traffic['reliefHours'] * 3600000, $now, $port, $account],
            [ArrayParameterType::STRING, ArrayParameterType::STRING],
        ) as $row) {
            $id = (string) $row['settlement_id'];
            $news[$id] ??= ['port' => $id, 'good' => (string) $row['commodity_id'], 'observedAt' => (int) $row['relief_at_ms']];
            if (count($news) >= $this->traffic['recoveries']) {
                break;
            }
        }

        return array_values($news);
    }
}
