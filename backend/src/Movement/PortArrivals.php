<?php

declare(strict_types=1);

namespace App\Movement;

use App\World\SharedData;
use Symfony\Contracts\Cache\CacheInterface;
use Symfony\Contracts\Cache\ItemInterface;

/**
 * Expected arrivals per port, a coarse hint of competition (docs/economy.md#expected-arrivals).
 *
 * Counts only NPC merchants that trade at the stalls, from the deterministic timetable and the
 * admin fleet assignments. Player ships are never read, so no answer can depend on where a
 * player is heading (ArchitectureTest keeps their tables and classes out of this file).
 *
 * @phpstan-import-type Lane from Shipping
 * @phpstan-import-type Vessel from MerchantFleet
 *
 * @phpstan-type Board array{fromMs:int,untilMs:int,nextMs:int,windowMs:int,levels:list<string>,ports:array<string,array{level:string,npcTraders:int}>}
 */
final class PortArrivals
{
    private readonly string $rulesPath;
    private readonly string $shippingPath;
    private readonly int $windowMs;
    private readonly int $tickMs;
    /** @var list<array{id:string,from:int}> ascending by `from` */
    private readonly array $levels;

    public function __construct(string $sharedDataDir, private readonly Shipping $shipping, private readonly MerchantFleet $fleet, private readonly CacheInterface $cache)
    {
        $this->rulesPath = $sharedDataDir.'/economy/port-arrivals.json';
        $this->shippingPath = $sharedDataDir.'/world/mediterranean/shipping.json';
        $rules = SharedData::json($this->rulesPath);
        $this->windowMs = Json::int($rules['windowMs']);
        $this->tickMs = Json::int($rules['tickMs']);
        $levels = array_map(static function (mixed $level): array {
            $level = Json::arr($level);

            return ['id' => Json::str($level['id']), 'from' => Json::int($level['from'])];
        }, array_values(Json::arr($rules['levels'])));
        usort($levels, static fn (array $a, array $b): int => $a['from'] <=> $b['from']);
        if ($this->windowMs <= 0 || $this->tickMs <= 0 || [] === $levels || 0 !== $levels[0]['from']) {
            throw new \UnexpectedValueException('port-arrivals.json: positive windowMs and tickMs, and a first level from 0.');
        }
        $this->levels = $levels;
    }

    /**
     * Every port with at least one trader due in the window that starts at the current tick.
     * Built once per tick and shared by every caller; using the latest known sailing pace at the opening bell.
     *
     * @return Board
     */
    public function board(int $nowMs): array
    {
        $from = intdiv($nowMs, $this->tickMs) * $this->tickMs;
        $key = 'weather_arrivals_'.md5($this->rulesPath.filemtime($this->rulesPath).filemtime($this->shippingPath).'@'.$from);

        /** @var Board */
        return $this->cache->get($key, function (ItemInterface $item) use ($from): array {
            $item->expiresAfter(intdiv($this->tickMs, 1000) + 60);
            $lanes = $this->shipping->catalogue();
            $counts = self::count($lanes, $this->fleet->schedule($lanes, $from), $from, $from + $this->windowMs, $this->shipping->clocks(array_keys($lanes), $from, $from));
            ksort($counts);
            $ports = [];
            foreach ($counts as $port => $due) {
                if ($due > 0) {
                    $ports[$port] = ['level' => $this->level($due), 'npcTraders' => $due];
                }
            }

            return [
                'fromMs' => $from,
                'untilMs' => $from + $this->windowMs,
                'nextMs' => $from + $this->tickMs,
                'windowMs' => $this->windowMs,
                'levels' => array_column($this->levels, 'id'),
                'ports' => $ports,
            ];
        });
    }

    /** The highest level whose threshold the count reaches. */
    public function level(int $due): string
    {
        $id = $this->levels[0]['id'];
        foreach ($this->levels as $level) {
            if ($due >= $level['from']) {
                $id = $level['id'];
            }
        }

        return $id;
    }

    /**
     * Count arrivals in (from, to] at the start of each dwell. Assigned ships count only
     * during their assignment. A home arrival uses the upcoming departure as cycle origin.
     *
     * @param array<int,Lane>            $lanes
     * @param iterable<Vessel>           $ships
     * @param array<string,PassageClock> $clocks
     *
     * @return array<string,int>
     */
    public static function count(array $lanes, iterable $ships, int $from, int $to, array $clocks = []): array
    {
        $due = [];
        foreach ($ships as $ship) {
            $lane = $lanes[$ship['route']] ?? null;
            $start = max($from, $ship['fromMs']);
            $stop = min($to, $ship['toMs']);
            if (!$ship['trades'] || null === $lane || $stop <= $start) {
                continue;
            }
            $clock = $clocks[$ship['id'].'/'.$ship['revision']] ?? null;
            $start = $clock?->at($start) ?? $start;
            $stop = $clock?->at($stop) ?? $stop;
            $trip = $lane['trip'];
            $cycle = 2 * $trip;
            foreach (array_reverse(Shipping::stops($lane)) as $stopAt) {
                $port = $stopAt['port'];
                $offset = $ship['phase'] - $stopAt['departMs'] + $stopAt['dwellMs'];
                $calls = self::floorDiv($stop + $offset, $cycle) - self::floorDiv($start + $offset, $cycle);
                $due[$port] = ($due[$port] ?? 0) + $calls;
            }
        }

        return $due;
    }

    private static function floorDiv(int $a, int $b): int
    {
        $q = intdiv($a, $b);

        return ($a % $b < 0) ? $q - 1 : $q;
    }
}
