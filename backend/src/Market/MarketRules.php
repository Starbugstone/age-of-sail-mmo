<?php

declare(strict_types=1);

namespace App\Market;

/**
 * @phpstan-type Line array{target:int,value:int,flow:int,swing:int}
 * @phpstan-type Band 'scarce'|'low'|'plenty'
 * @phpstan-type PublicQuote array{buy:int,sell:int,stockBand:Band,roomBand:Band}
 *
 * @phpstan-import-type Stream from MerchantSupply
 *
 * @phpstan-type Rules array{stockBands:array{lowAtPercent:int,plentyAtPercent:int},merchants:array{windowSeconds:int,lotPercent:int,recoveryCallsPerDay:int},tiers:list<array{name:string,reserve:int,swing:int,flow:int}>,baseMinor:array<string,int>,tickSeconds:int,spread:int,orderTolerancePercent:int,startingPurseMinor:int}
 * @phpstan-type Good array{id:string,name:string,unitMassKg:int,class:string,baseMinor:int,reservePercent:int}
 * @phpstan-type Trade array{export:string,import:string,staples:list<string>,makes:list<string>,wants:list<string>,traffic?:array<string,int>}
 */
final class MarketRules
{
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
    private int $produceBias;
    private int $wantBias;
    private string $version;

    public function __construct(string $sharedDataDir)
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
        /** @var array{towns:array<string,Trade>} $ports */
        $ports = json_decode($table, true, 32, \JSON_THROW_ON_ERROR);
        $this->towns = $ports['towns'];
        $this->version = substr(md5($catalogue.$table.json_encode($this->rules, \JSON_THROW_ON_ERROR)), 0, 12);
    }

    /** Changes whenever a definition that moves a price or a listing changes. */
    public function version(): string
    {
        return $this->version;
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
     * up to two regional goods cheaply and wants a few others dearly (port-goods.json).
     *
     * @return array<string,Line>
     */
    public function lines(string $port, int $rank): array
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
            $bias = match (true) {
                $id === $trade['export'] => -22,
                $id === $trade['import'] => 25,
                in_array($id, $trade['makes'], true) => -$this->produceBias,
                in_array($id, $trade['wants'], true) => $this->wantBias,
                default => 0,
            };
            $reserve = null === $good ? $tier['reserve'] : max(4, intdiv($tier['reserve'] * $good['reservePercent'], 100));
            $target = max(2, intdiv($reserve * (100 - $bias + $code % 15 - 7), 100));
            // Recovery scales with the line (a line at the tier reserve recovers the tier flow, a small
            // luxury line a share of it) and with its merchant traffic: a line with as many trading
            // calls a day as recoveryCallsPerDay recovers twice as fast as one no lane serves.
            $busy = $this->rules['merchants']['recoveryCallsPerDay'];
            $den = $tier['reserve'] * $busy;
            $lines[$id] = [
                'target' => $target,
                'value' => intdiv(($good['baseMinor'] ?? $this->rules['baseMinor'][$id]) * (100 + $bias + $code % 11 - 5), 100),
                'flow' => max(1, intdiv($tier['flow'] * $target * ($busy + ($trade['traffic'][$id] ?? 0)) + $den - 1, $den)), 'swing' => $tier['swing'],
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
        return $this->rules['merchants']['windowSeconds'] * 1000;
    }

    /**
     * Merchant units on this line at `nowMs`, from the trading calls of its good at its port.
     *
     * @param Line             $line
     * @param iterable<Stream> $streams
     */
    public function merchant(array $line, iterable $streams, int $nowMs): int
    {
        return MerchantSupply::units($streams, MerchantSupply::lot($line['target'], $this->rules['merchants']['lotPercent']), $nowMs, $this->merchantWindowMs());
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
