<?php

declare(strict_types=1);

namespace App\Market;

/**
 * Deterministic regional market events (docs/economy.md#regional-market-events): harvests,
 * storms, blockades. Pure and stateless: the schedule is a function of the seed and the UTC date,
 * so every request, the cron and the browser's solo mode (atlas/regionalEvents.ts) agree without
 * storing anything.
 *
 * Each region runs on windows of `windowDays` UTC days, staggered per region. A window holds at
 * most one event, drawn from the window's first UTC date: one good of the region, a start within
 * the window's first `startWithinTicks`, a duration and the kind's percent shifts of the line's
 * target and value. A shift ramps linearly over `rampTicks` at each end, so no price steps at
 * midnight or at the start tick. Every event ends at least `quietTicks` before its window does,
 * so each region has a quiet run at the end of every window; projection uses it to stay bounded.
 *
 * Ticks are the half-hour market ticks (MarketRules::tick). "The shift at tick k" is the shift in
 * force during the half hour that starts at tick k.
 *
 * @phpstan-type Kind array{id:string,from:'made'|'traded',label:string,cause:string,weight:int,goods:list<string>|null,targetPercent:int,valuePercent:int}
 * @phpstan-type Event array{key:string,region:string,kind:string,commodity:string,start:int,end:int,targetPercent:int,valuePercent:int}
 * @phpstan-type Shift array{target:int,value:int}
 * @phpstan-type Config array{foodDelays:array{windowTicks:int,startWithinTicks:int,minTicks:int,maxTicks:int,chanceByRank:list<int>,extensionPercent:int,extensionTicks:int,regionalPeriod:int,regionalPercent:int,regionalTicks:int,recoveryTicks:int,subsistencePercent:int,rationPercent:int,cause:string},seed:int,windowDays:int,chancePercent:int,startWithinTicks:int,minDurationTicks:int,maxDurationTicks:int,rampTicks:int,quietTicks:int,regions:list<array{id:string,name:string}>,kinds:list<Kind>}
 */
final class RegionalEvents
{
    private const TICKS_PER_DAY = 48;

    /** @var Config */
    private array $config;
    private int $seed;
    /** @var array<string,string> */
    private array $names = [];
    /** @var array<string,string> port id => region id */
    private array $ports = [];
    /** @var array<string,array{made:list<string>,traded:list<string>,ports:list<string>}> */
    private array $goods = [];
    /** @var array<string,Event|null> drawn windows, by region and window index */
    private array $drawn = [];
    private int $targetMin = 0;
    private int $targetMax = 0;

    /**
     * A null seed uses the public seed of market-events.json (solo play and parity vectors).
     * Disabled, every window is calm (the functional tests' default, MARKET_EVENTS=0).
     */
    public function __construct(string $sharedDataDir, ?int $seed = null, private readonly bool $enabled = true)
    {
        /** @var Config $config */
        $config = json_decode((string) file_get_contents($sharedDataDir.'/economy/market-events.json'), true, 32, \JSON_THROW_ON_ERROR);
        /** @var array{regions:array<string,array{made:list<string>,traded:list<string>,ports:list<string>}>} $table */
        $table = json_decode((string) file_get_contents($sharedDataDir.'/economy/market-regions.json'), true, 32, \JSON_THROW_ON_ERROR);
        $this->config = $config;
        $this->seed = $seed ?? $config['seed'];
        foreach ($config['regions'] as $region) {
            $this->names[$region['id']] = $region['name'];
        }
        foreach ($table['regions'] as $id => $region) {
            $this->goods[$id] = $region;
            foreach ($region['ports'] as $port) {
                $this->ports[$port] = $id;
            }
        }
        foreach ($config['kinds'] as $kind) {
            $this->targetMin = min($this->targetMin, $kind['targetPercent']);
            $this->targetMax = max($this->targetMax, $kind['targetPercent']);
        }
    }

    public function region(string $port): ?string
    {
        return $this->ports[$port] ?? null;
    }

    /** @return list<string> */
    public function ports(string $region): array
    {
        return $this->goods[$region]['ports'] ?? [];
    }

    public function regionName(string $region): string
    {
        return $this->names[$region] ?? $region;
    }

    /** @return Kind|null */
    public function kind(string $id): ?array
    {
        foreach ($this->config['kinds'] as $kind) {
            if ($kind['id'] === $id) {
                return $kind;
            }
        }

        return null;
    }

    /** @return list<string> */
    public function regions(): array
    {
        return array_keys($this->names);
    }

    /**
     * The lowest and highest target shift any kind applies, in percent (0 included).
     *
     * @return array{int,int}
     */
    public function targetRange(): array
    {
        return [$this->targetMin, $this->targetMax];
    }

    public function rampTicks(): int
    {
        return $this->config['rampTicks'];
    }

    public function quietTicks(): int
    {
        return $this->config['quietTicks'];
    }

    private function windowTicks(): int
    {
        return $this->config['windowDays'] * self::TICKS_PER_DAY;
    }

    /**
     * Late inland deliveries, independent of the regional price draws. Stagger towns over the
     * whole window and leave time for ordinary recovery before another delay can start.
     *
     * @return list<array{int,int}> half-open intervals overlapping [from,to)
     */
    public function foodDelays(string $port, int $rank, int $from, int $to): array
    {
        $c = $this->config['foodDelays'];
        $chance = $c['chanceByRank'][$rank - 1];
        if (!$this->enabled || !$chance || $from >= $to) {
            return [];
        }
        $key = 'food/'.$this->seed.'/'.$port;
        $period = $c['windowTicks'];
        $phase = self::hash($key.'/phase') % $period;
        $first = $phase + (int) floor(($from - $phase) / $period) * $period;
        // A shared regional interruption replaces nearby local draws. Include neighbours
        // outside the query so a one-tick read and a full replay always agree.
        $disruptions = $delays = [];
        $region = 'relief/'.$this->seed.'/'.($this->ports[$port] ?? $port);
        $cycle = $c['regionalPeriod'];
        $offset = self::hash($region) % $cycle;
        $buffer = $c['regionalTicks'] + 96 + $c['maxTicks'] + $c['extensionTicks'];
        for ($start = $offset + (int) floor(($from - $buffer - $offset) / $cycle) * $cycle; $start < $to + $buffer; $start += $cycle) {
            if (self::hash($key.'/regional/'.$start) % 100 >= $c['regionalPercent']) {
                continue;
            }
            $end = $start + $c['regionalTicks'];
            $disruptions[] = [$start, $end];
            if ($start < $to && $end > $from) {
                $delays[] = [$start, $end];
            }
        }
        for ($window = $first; $window < $to; $window += $period) {
            $draw = $key.'/'.$window;
            if (self::hash($draw.'/chance') % 100 >= $chance) {
                continue;
            }
            $start = $window + self::hash($draw.'/start') % $c['startWithinTicks'];
            $end = $start + $c['minTicks'] + self::hash($draw.'/length') % ($c['maxTicks'] - $c['minTicks'] + 1);
            if (self::hash($draw.'/prolonged') % 100 < $c['extensionPercent']) {
                $end += $c['extensionTicks'];
            }
            foreach ($disruptions as [$onset, $finish]) {
                if ($end + 96 > $onset && $start < $finish + 96) {
                    continue 2;
                }
            }
            if ($start < $to && $end > $from) {
                $delays[] = [$start, $end];
            }
        }
        sort($delays);

        return $delays;
    }

    public function recoveryTicks(): int
    {
        return $this->config['foodDelays']['recoveryTicks'];
    }

    public function subsistencePercent(): int
    {
        return $this->config['foodDelays']['subsistencePercent'];
    }

    public function emergencyRationPercent(): int
    {
        return $this->config['foodDelays']['rationPercent'];
    }

    public function foodDelayCause(): string
    {
        return $this->config['foodDelays']['cause'];
    }

    /** Days by which this region's windows are offset, so regions do not all turn over together. */
    private function phase(string $region): int
    {
        return self::hash('market-events/'.$this->seed.'/'.$region.'/phase') % $this->config['windowDays'];
    }

    /** Index of the region's window holding this tick. */
    private function window(string $region, int $tick): int
    {
        $offset = $tick - $this->phase($region) * self::TICKS_PER_DAY;

        return intdiv($offset, $this->windowTicks()) - ($offset < 0 && 0 !== $offset % $this->windowTicks() ? 1 : 0);
    }

    private function windowStart(string $region, int $window): int
    {
        return $window * $this->windowTicks() + $this->phase($region) * self::TICKS_PER_DAY;
    }

    /**
     * The event drawn for one window of a region, or null when the window is calm. Drawn only
     * from the seed, the region and the window's first UTC date (day number since 1970-01-01).
     * Its key, region/day/kind/good/start-end, names it in the market moves feed.
     *
     * @return Event|null
     */
    public function drawn(string $region, int $window): ?array
    {
        $memo = $region.'/'.$window;
        if (\array_key_exists($memo, $this->drawn)) {
            return $this->drawn[$memo];
        }
        $c = $this->config;
        $start = $this->windowStart($region, $window);
        $day = intdiv($start, self::TICKS_PER_DAY);
        $key = 'market-events/'.$this->seed.'/'.$region.'/'.$day;
        $event = null;
        if ($this->enabled && isset($this->goods[$region]) && self::hash($key.'/chance') % 100 < $c['chancePercent']) {
            $choices = [];
            $total = 0;
            foreach ($c['kinds'] as $kind) {
                $goods = array_values(array_filter($this->goods[$region][$kind['from']], static fn (string $g): bool => null === $kind['goods'] || \in_array($g, $kind['goods'], true)));
                if ([] !== $goods && $kind['weight'] > 0) {
                    $choices[] = [$kind, $goods];
                    $total += $kind['weight'];
                }
            }
            if ($total > 0) {
                $roll = self::hash($key.'/kind') % $total;
                foreach ($choices as [$kind, $goods]) {
                    if ($roll < $kind['weight']) {
                        $good = $goods[self::hash($key.'/good') % \count($goods)];
                        $from = $start + self::hash($key.'/start') % $c['startWithinTicks'];
                        $length = $c['minDurationTicks'] + self::hash($key.'/length') % ($c['maxDurationTicks'] - $c['minDurationTicks'] + 1);
                        $event = [
                            'key' => $region.'/'.$day.'/'.$kind['id'].'/'.$good.'/'.$from.'-'.($from + $length), 'region' => $region, 'kind' => $kind['id'], 'commodity' => $good,
                            'start' => $from, 'end' => $from + $length, 'targetPercent' => $kind['targetPercent'], 'valuePercent' => $kind['valuePercent'],
                        ];
                        break;
                    }
                    $roll -= $kind['weight'];
                }
            }
        }

        return $this->drawn[$memo] = $event;
    }

    /**
     * Ramp strength of an event at a tick, 0..rampTicks: up one step a tick from the start tick,
     * full in between, and down one step a tick to 0 at the end tick.
     *
     * @param Event $event
     */
    public function strength(array $event, int $tick): int
    {
        if ($tick < $event['start'] || $tick >= $event['end']) {
            return 0;
        }

        return min($this->config['rampTicks'], $tick - $event['start'] + 1, $event['end'] - $tick);
    }

    public function cause(string $port, string $good, int $tick): ?string
    {
        $region = $this->region($port);
        $event = null === $region ? null : $this->drawn($region, $this->window($region, $tick));
        if (null === $event || $event['commodity'] !== $good || !$this->strength($event, $tick)) {
            return null;
        }

        return $this->kind($event['kind'])['cause'] ?? null;
    }

    /**
     * Percent shifts of a region's good during the half hour starting at this tick.
     *
     * @return Shift
     */
    public function shift(?string $region, string $good, int $tick): array
    {
        $event = null === $region ? null : $this->drawn($region, $this->window($region, $tick));
        if (null === $event || $event['commodity'] !== $good) {
            return ['target' => 0, 'value' => 0];
        }
        $s = $this->strength($event, $tick);
        $r = $this->config['rampTicks'];

        return ['target' => intdiv($event['targetPercent'] * $s, $r), 'value' => intdiv($event['valuePercent'] * $s, $r)];
    }

    /**
     * Ticks k in (from, to) at which the shift of this good may differ from the shift at k − 1,
     * ascending. Only ramp ticks qualify, so a window adds at most 2 × rampTicks.
     *
     * @return list<int>
     */
    public function changes(?string $region, string $good, int $from, int $to): array
    {
        if (null === $region || $to - $from < 2) {
            return [];
        }
        $r = $this->config['rampTicks'];
        $ticks = [];
        for ($w = $this->window($region, $from), $last = $this->window($region, $to); $w <= $last; ++$w) {
            $event = $this->drawn($region, $w);
            if (null === $event || $event['commodity'] !== $good) {
                continue;
            }
            foreach ([[$event['start'], $event['start'] + $r - 1], [$event['end'] - $r + 1, $event['end']]] as [$lo, $hi]) {
                for ($k = max($lo, $from + 1); $k <= min($hi, $to - 1); ++$k) {
                    $ticks[] = $k;
                }
            }
        }

        return $ticks;
    }

    /**
     * The latest tick q ≤ to that ends a quiet run of at least quietTicks lying inside [from, q):
     * no event of the region is in force on [q − quietTicks, q). Null when no such run fits.
     */
    public function settled(?string $region, int $from, int $to): ?int
    {
        if (null === $region) {
            return null;
        }
        $q = $this->windowStart($region, $this->window($region, $to));

        return $q - $this->config['quietTicks'] >= $from ? $q : null;
    }

    /**
     * Every event that is in force at some tick of [from, to), all regions, by start then region.
     *
     * @return list<Event>
     */
    public function between(int $from, int $to): array
    {
        $events = [];
        foreach ($this->regions() as $region) {
            for ($w = $this->window($region, $from), $last = $this->window($region, $to); $w <= $last; ++$w) {
                $event = $this->drawn($region, $w);
                if (null !== $event && $event['start'] < $to && $event['end'] > $from) {
                    $events[] = $event;
                }
            }
        }
        usort($events, static fn (array $a, array $b): int => [$a['start'], $a['region']] <=> [$b['start'], $b['region']]);

        return $events;
    }

    /** Changes whenever a shift in force changes: part of MarketRules::version() and every price cache key. */
    public function signature(int $tick): string
    {
        $parts = [];
        foreach ($this->between($tick, $tick + 1) as $event) {
            $parts[] = $event['key'].'@'.$this->strength($event, $tick);
        }

        return [] === $parts ? 'calm' : substr(md5(implode(',', $parts)), 0, 8);
    }

    /** scheduleHash of @aos/contracts: FNV-1a over the key's bytes with a final avalanche. Keys are ASCII. */
    public static function hash(string $key): int
    {
        $h = 0x811C9DC5;
        for ($i = 0, $n = \strlen($key); $i < $n; ++$i) {
            $h = self::mul($h ^ \ord($key[$i]), 0x01000193);
        }
        $h = self::mul($h ^ ($h >> 16), 0x85EBCA6B);
        $h = self::mul($h ^ ($h >> 13), 0xC2B2AE35);

        return ($h ^ ($h >> 16)) & 0xFFFFFFFF;
    }

    /** 32-bit wrapping multiply without overflowing PHP's 64-bit integers. */
    private static function mul(int $a, int $b): int
    {
        return ($a * ($b & 0xFFFF) + ((($a * ($b >> 16)) & 0xFFFF) << 16)) & 0xFFFFFFFF;
    }
}
