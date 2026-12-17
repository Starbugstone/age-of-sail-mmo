<?php

declare(strict_types=1);

namespace App\Market;

/**
 * @phpstan-type Line array{target:int,value:int,flow:int,swing:int,cause?:string}
 * @phpstan-type Band 'scarce'|'low'|'plenty'
 * @phpstan-type PublicQuote array{buy:int,sell:int,stockBand:Band,roomBand:Band,cause?:string}
 *
 * @phpstan-import-type Stream from MerchantSupply
 *
 * @phpstan-type Leads array{rangeKm:int,evaluate:int,nearby:int,keep:int}
 * @phpstan-type Rules array{hub:array{ordinarySwing:int,tradeSwing:int,extraBias:int},freight:array{peakHours:int,durationHours:int,capPercent:int},stockBands:array{lowAtPercent:int,plentyAtPercent:int},merchants:array{windowSeconds:int,lotPercent:int,recoveryCallsPerDay:int},tiers:list<array{name:string,reserve:int,swing:int,flow:int}>,baseMinor:array<string,int>,tickSeconds:int,spread:int,stepCapPercent:int,orderTolerancePercent:int,startingPurseMinor:int,leads:Leads}
 * @phpstan-type Good array{id:string,name:string,unitMassKg:int,class:string,baseMinor:int,reservePercent:int,makerReserve?:int}
 * @phpstan-type Trade array{export:string,import:string,staples:list<string>,makes:list<string>,wants:list<string>,traffic?:array<string,int>,premium?:array<string,int>}
 */
final class MarketRules
{
    /**
     * Catch-up cap for a stock row whose recovery cannot settle within an event-free run (an admin
     * recovery rate far below the default): the projection then starts at most this many ticks back.
     */
    public const MAX_CATCHUP_TICKS = 1440;
    /** @var Rules */
    private array $rules;
    /** @var array<string,int> */
    private array $mass = [];
    /** @var array<string,string> */
    private array $names = [];
    /** @var array<string,Good> speciality and luxury goods, in catalogue order after the staples */
    private array $goods = [];
    /** @var array<string,Trade> */
    private array $towns;
    /** @var array<int,array<int,int>> units by route and call kind */
    private array $freight;
    private int $produceBias;
    private int $wantBias;
    private string $version;
    private RegionalEvents $events;
    /** @var array<string,array<string,Line>> lines before events, by port and rank */
    private array $base = [];

    /**
     * @param int|null $marketEventSeed The server's own schedule seed (MARKET_EVENT_SEED), so its
     *                                  events cannot be read from the public data; null uses the
     *                                  public seed (solo play, parity vectors, dev and test)
     * @param bool     $marketEvents    false keeps every market calm (MARKET_EVENTS=0 in the test env)
     */
    public function __construct(string $sharedDataDir, ?int $marketEventSeed = null, bool $marketEvents = true)
    {
        /** @var Rules $rules */
        $rules = json_decode((string) file_get_contents($sharedDataDir.'/economy/coastal-markets.json'), true, 32, \JSON_THROW_ON_ERROR);
        $this->rules = $rules;
        /** @var array{commodities:list<array{id:string,name:string,unitMassKg:int}>} $data */
        $data = json_decode((string) file_get_contents($sharedDataDir.'/economy/commodities.json'), true, 32, \JSON_THROW_ON_ERROR);
        foreach ($data['commodities'] as $c) {
            $this->mass[$c['id']] = $c['unitMassKg'];
            $this->names[$c['id']] = $c['name'];
        }
        $catalogue = (string) file_get_contents($sharedDataDir.'/economy/goods.json');
        $table = (string) file_get_contents($sharedDataDir.'/economy/port-goods.json');
        /** @var array{produceBias:int,wantBias:int,goods:list<Good>} $goods */
        $goods = json_decode($catalogue, true, 32, \JSON_THROW_ON_ERROR);
        foreach ($goods['goods'] as $good) {
            $this->goods[$good['id']] = $good;
            $this->mass[$good['id']] = $good['unitMassKg'];
            $this->names[$good['id']] = $good['name'];
        }
        $this->produceBias = $goods['produceBias'];
        $this->wantBias = $goods['wantBias'];
        /** @var array{towns:array<string,Trade>,freight:array<int,array<int,int>>} $ports */
        $ports = json_decode($table, true, 32, \JSON_THROW_ON_ERROR);
        $this->towns = $ports['towns'];
        $this->freight = $ports['freight'];
        $events = (string) file_get_contents($sharedDataDir.'/economy/market-events.json').file_get_contents($sharedDataDir.'/economy/market-regions.json');
        $this->events = new RegionalEvents($sharedDataDir, $marketEventSeed, $marketEvents);
        $this->version = substr(md5($catalogue.$table.$events.json_encode($this->rules, \JSON_THROW_ON_ERROR).($marketEventSeed ?? 'public').($marketEvents ? '' : 'calm')), 0, 12);
    }

    /** The container's factory: the schedule seed from MARKET_EVENT_SEED (see eventSeed()). */
    public static function fromEnv(string $sharedDataDir, string $marketEventSeed, string $environment, bool $marketEvents): self
    {
        return new self($sharedDataDir, self::eventSeed($marketEventSeed, $environment, $marketEvents), $marketEvents);
    }

    /**
     * The online event schedule's seed (docs/economy.md#regional-market-events). It is its own
     * setting, not derived from APP_SECRET, so rotating the secret never redraws the economy and a
     * leaked secret does not reveal the schedule. Changing it redraws every coming event. Unset,
     * dev and test use the public seed; production with events on refuses to run without it, and
     * the readiness check reports that before a release goes live.
     */
    public static function eventSeed(string $raw, string $environment, bool $marketEvents): ?int
    {
        $raw = trim($raw);
        if ('' === $raw) {
            if ('prod' === $environment && $marketEvents) {
                throw new \RuntimeException('Set MARKET_EVENT_SEED to a private positive integer, or MARKET_EVENTS=0 (docs/deployment.md).');
            }

            return null;
        }
        if (1 !== preg_match('/^[1-9]\d{0,17}$/D', $raw)) {
            throw new \RuntimeException('MARKET_EVENT_SEED must be a positive integer of at most 18 digits.');
        }

        return (int) $raw;
    }

    /**
     * Changes whenever a definition that moves a price or a listing changes, or an event shift in
     * force at this tick changes: every cache of prices keys on it.
     */
    public function version(int $tick): string
    {
        return $this->version.'-'.$this->events->signature($tick);
    }

    public function events(): RegionalEvents
    {
        return $this->events;
    }

    /** Any commodity a hold or entrepôt may carry: the staples, then the regional goods. */
    public function known(string $id): bool
    {
        return isset($this->mass[$id]);
    }

    public function name(string $id): string
    {
        return $this->names[$id] ?? $id;
    }

    /** @return Trade */
    public function trade(string $port): array
    {
        return $this->towns[$port] ?? throw new \LogicException('No goods for '.$port.': regenerate port-goods.json.');
    }

    /**
     * Which side of the trade this town is on for a good: it sells its export and the goods it makes
     * cheap, pays dear for its import and the goods it wants, and only trades the rest. The map
     * average weighs the three sides equally (MapAverage).
     *
     * @return MapAverage::*
     */
    public function side(string $port, string $id): int
    {
        $trade = $this->trade($port);

        return match (true) {
            $id === $trade['export'], in_array($id, $trade['makes'], true) => MapAverage::CHEAP,
            $id === $trade['import'], in_array($id, $trade['wants'], true) => MapAverage::DEAR,
            default => MapAverage::PLAIN,
        };
    }

    /**
     * Trade lead limits (docs/economy.md#trade-leads): straight-line range, how many dearest and
     * nearest buyers are priced, and how many are kept per good.
     *
     * @return Leads
     */
    public function leads(): array
    {
        return $this->rules['leads'];
    }

    public function grant(): int
    {
        return $this->rules['startingPurseMinor'];
    }

    public function tickStartMs(int $tick): int
    {
        return $tick * $this->rules['tickSeconds'] * 1000;
    }

    public function tick(int $seconds): int
    {
        return intdiv($seconds, $this->rules['tickSeconds']);
    }

    public function baseMinor(string $id): int
    {
        return $this->goods[$id]['baseMinor'] ?? $this->rules['baseMinor'][$id] ?? 0;
    }

    public function unitMassKg(string $id): int
    {
        return $this->mass[$id] ?? throw new \LogicException('Unknown cargo');
    }

    /** @param array<string,int> $hold */
    public function mass(array $hold): int
    {
        $kg = 0;
        foreach ($hold as $id => $units) {
            $kg += $units * ($this->mass[$id] ?? throw new \LogicException('Unknown cargo'));
        }

        return $kg;
    }

    /**
     * The goods this settlement trades, staples first. A town exports and imports one staple, makes
     * up to two regional goods cheaply and wants a few others dearly (port-goods.json). A regional
     * event in force at this tick shifts a line's target and value (RegionalEvents).
     *
     * @return array<string,Line>
     */
    public function lines(string $port, int $rank, int $tick): array
    {
        $region = $this->events->region($port);
        $lines = [];
        foreach ($this->calmLines($port, $rank) as $id => $line) {
            $lines[$id] = $this->shifted($line, $this->events->shift($region, $id, $tick));
        }

        return $lines;
    }

    /**
     * The one place events touch a line: target and value shifted by whole percents, flow and
     * swing kept, so recovery speed does not change with an event.
     *
     * @param Line                        $line
     * @param array{target:int,value:int} $shift
     *
     * @return Line
     */
    private function shifted(array $line, array $shift): array
    {
        if (0 === $shift['target'] && 0 === $shift['value']) {
            return $line;
        }

        return [...$line, 'target' => max(2, intdiv($line['target'] * (100 + $shift['target']), 100)), 'value' => max(1, intdiv($line['value'] * (100 + $shift['value']), 100))];
    }

    /**
     * Stock advanced from tick $from to tick $to by the recovery rule, each half hour at the line
     * in force during it: the old rate up to an event boundary, the new one after
     * (docs/economy.md#regional-market-events). Exact and bounded: when the region had an
     * event-free run long enough for this line to settle at its calm target, the walk starts at
     * the end of that run; otherwise (an admin recovery rate far below the default) it starts at
     * most MAX_CATCHUP_TICKS back.
     *
     * @param (\Closure(Line): Line)|null $policy the stock row's admin overrides
     */
    public function advance(string $port, int $rank, string $id, int $units, int $from, int $to, ?\Closure $policy = null): int
    {
        $base = $this->calmLines($port, $rank)[$id] ?? throw new \LogicException('Not listed: '.$id);
        $policy ??= self::unchanged(...);
        $calm = $policy($base);
        if ($to <= $from || 0 === $calm['flow']) {
            return $units;
        }
        $region = $this->events->region($port);
        $q = $this->events->settled($region, $from, $to);
        if (null !== $q) {
            [$lo, $hi] = $this->events->targetRange();
            $low = $policy($this->shifted($base, ['target' => $lo, 'value' => 0]))['target'];
            $high = $policy($this->shifted($base, ['target' => $hi, 'value' => 0]))['target'];
            $reach = max(abs($units - $calm['target']), $calm['target'] - $low, $high - $calm['target']);
            if ($reach <= $this->events->quietTicks() * $calm['flow']) {
                [$units, $from] = [$calm['target'], $q];
            }
        }
        $at = $from = max($from, $to - self::MAX_CATCHUP_TICKS);
        foreach ($this->events->changes($region, $id, $from, $to) as $next) {
            $units = $this->recover($policy($this->shifted($base, $this->events->shift($region, $id, $at))), $units, $next - $at);
            $at = $next;
        }

        return $this->recover($policy($this->shifted($base, $this->events->shift($region, $id, $at))), $units, $to - $at);
    }

    /**
     * @param Line $line
     *
     * @return Line
     */
    private static function unchanged(array $line): array
    {
        return $line;
    }

    /** Stock of a line no order or admin has touched: its calm target, advanced through the events. */
    public function rest(string $port, int $rank, string $id, int $tick): int
    {
        $base = $this->calmLines($port, $rank)[$id] ?? throw new \LogicException('Not listed: '.$id);

        return $this->advance($port, $rank, $id, $base['target'], 0, $tick);
    }

    /**
     * The lines with no event in force: what lines() returns in a calm half hour.
     *
     * @return array<string,Line>
     */
    public function calmLines(string $port, int $rank): array
    {
        return $this->base[$port.'/'.$rank] ??= $this->defaults($port, $rank);
    }

    /** @return array<string,Line> */
    private function defaults(string $port, int $rank): array
    {
        $seed = (int) substr($port, 3);
        $trade = $this->trade($port);
        $tier = $this->rules['tiers'][$rank - 1];
        $order = [...array_keys($this->rules['baseMinor']), ...array_keys($this->goods)];
        $listed = array_flip([...$trade['staples'], ...$trade['makes'], ...$trade['wants']]);
        $lines = [];
        foreach ($order as $index => $id) {
            if (!isset($listed[$id])) {
                continue;
            }
            $good = $this->goods[$id] ?? null;
            $code = intdiv($seed, 13) + $index * 37;
            $made = in_array($id, $trade['makes'], true);
            $bias = match (true) {
                $id === $trade['export'] => -22,
                $id === $trade['import'] => 25,
                $made => -$this->produceBias,
                in_array($id, $trade['wants'], true) => $this->wantBias,
                default => 0,
            };
            // A scarce good is stocked deeper where it is made, and a wanting town far from the
            // nearest maker pays more: on the price only, so distance does not shrink its room.
            $reserve = null === $good ? $tier['reserve'] : max(4, intdiv($tier['reserve'] * $good['reservePercent'], 100)) * ($made ? $good['makerReserve'] ?? 1 : 1);
            $premium = $trade['premium'][$id] ?? 0;
            $target = max(2, intdiv($reserve * (100 - $bias + $code % 15 - 7), 100));
            // Recovery scales with the line (a line at the tier reserve recovers the tier flow, a small
            // luxury line a share of it) and with its merchant traffic: a line with as many trading
            // calls a day as recoveryCallsPerDay recovers twice as fast as one no lane serves.
            $busy = $this->rules['merchants']['recoveryCallsPerDay'];
            $den = $tier['reserve'] * $busy;
            $hub = $this->rules['hub'];
            $extra = 1 === $rank ? ($bias <=> 0) * $hub['extraBias'] : 0;
            $swing = 1 === $rank ? $hub[0 === $bias ? 'ordinarySwing' : 'tradeSwing'] : $tier['swing'];
            $lines[$id] = [
                'target' => $target,
                'value' => intdiv(($good['baseMinor'] ?? $this->rules['baseMinor'][$id]) * (100 + $bias + $extra + $premium + $code % 11 - 5), 100),
                'flow' => max(1, intdiv($tier['flow'] * $target * ($busy + ($trade['traffic'][$id] ?? 0)) + $den - 1, $den)),
                // One unit never moves the price by more than stepCapPercent, so a line of a few
                // units swings less than its tier (docs/economy.md#pricing-and-replenishment).
                'swing' => min($swing, $this->rules['stepCapPercent'] * $target),
            ];
        }

        return $lines;
    }

    /**
     * The order total for the units occupying stock slots lo..hi, rounded once against the
     * captain: buys up, sales down. Slot b is the unit that moves the pricing stock between b − 1
     * and b; it is priced at the midpoint, value × (1 + swing% × (target − b + ½) / target), so a
     * unit bought and sold back crosses the same slot and loses only the spread. The arithmetic
     * series is summed exactly in integers (doubled to keep the half). Splitting an order rounds
     * more than once, so it never costs less (or earns more) than the single order.
     *
     * @param Line $line
     */
    private function series(array $line, int $lo, int $hi, bool $buy): int
    {
        $target = $line['target'];
        $n = $hi - $lo + 1;
        $slots = $n * (200 * $target + $line['swing'] * (2 * $target + 1)) - $line['swing'] * $n * ($lo + $hi);
        $den = 20000 * $target;
        $scaled = $line['value'] * $slots * (100 + ($buy ? 1 : -1) * $this->rules['spread']);

        return intdiv($scaled + ($buy ? $den - 1 : 0), $den);
    }

    /**
     * Posted price of the next unit at this pricing stock: buy prices round up, sell prices down.
     *
     * @param Line $line
     */
    public function unit(array $line, int $basis, bool $buy): int
    {
        return $buy ? $this->series($line, $basis, $basis, true) : $this->series($line, $basis + 1, $basis + 1, false);
    }

    /**
     * Public prices expose no physical quantity: the live spot price (the next unit each way) and
     * bands of the live stock.
     *
     * @param Line $line
     *
     * @return PublicQuote
     */
    public function publicQuote(array $line, int $stock): array
    {
        $target = $line['target'];

        return [
            'buy' => $this->unit($line, $stock, true), 'sell' => $this->unit($line, $stock, false),
            ...array_intersect_key($line, ['cause' => true]),
            'stockBand' => $this->band($stock, $target), 'roomBand' => $this->band(2 * $target - $stock, $target),
        ];
    }

    /** @return Band */
    private function band(int $count, int $target): string
    {
        $bands = $this->rules['stockBands'];

        return match (true) {
            $count * 100 >= $target * $bands['plentyAtPercent'] => 'plenty',
            $count * 100 >= $target * $bands['lowAtPercent'] => 'low',
            default => 'scarce',
        };
    }

    /** Halfway between the posted buy and sell price, the figure the map-wide average uses.
     *
     * @param Line $line
     */
    public function mid(array $line, int $basis): int
    {
        return intdiv($this->unit($line, $basis, true) + $this->unit($line, $basis, false), 2);
    }

    /** @param Line $line */
    public function recover(array $line, int $units, int $ticks): int
    {
        $diff = $line['target'] - $units;

        return $units + ($diff <=> 0) * min(abs($diff), max(0, $ticks) * $line['flow']);
    }

    /**
     * Total of an order priced along the curve from the live stock, or null when the stock or the
     * market's capacity cannot fill it. Merchant deliveries are stock like any other
     * (MerchantSupply), so they move the price from the moment they land.
     *
     * @param Line $line
     */
    public function quote(array $line, int $stock, bool $buy, int $units): ?int
    {
        if ($units < 1 || ($buy ? $stock < $units : $stock + $units > 2 * $line['target'])) {
            return null;
        }

        return $buy ? $this->series($line, $stock - $units + 1, $stock, true) : $this->series($line, $stock + 1, $stock + $units, false);
    }

    /** How long a merchant lot stays in the stock after its call. */
    public function merchantWindowMs(): int
    {
        return max($this->rules['merchants']['windowSeconds'], $this->rules['freight']['durationHours'] * 3600) * 1000;
    }

    /**
     * Merchant units on this line at `nowMs`, from the trading calls of its good at its port.
     *
     * @param Line             $line
     * @param iterable<Stream> $streams
     */
    public function merchant(array $line, iterable $streams, int $nowMs): int
    {
        $noise = $this->rules['merchants'];
        $freight = $this->rules['freight'];

        return MerchantSupply::units(
            $streams, MerchantSupply::lot($line['target'], $noise['lotPercent']), $nowMs, $noise['windowSeconds'] * 1000,
            $this->freight, $freight['peakHours'] * 3600000, $freight['durationHours'] * 3600000,
            intdiv($line['target'] * $freight['capPercent'], 100),
        );
    }

    /**
     * The limit the game sends with a quote: the most a buy may cost or the least a sale may earn.
     * Price moves within the tolerance fill; beyond it the order is refused with a new quote.
     */
    public function limit(int $total, bool $buy): int
    {
        $slack = intdiv($total * $this->rules['orderTolerancePercent'], 100);

        return $buy ? $total + $slack : $total - $slack;
    }
}
