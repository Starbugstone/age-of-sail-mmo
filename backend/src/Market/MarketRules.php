<?php

declare(strict_types=1);

namespace App\Market;

/**
 * @phpstan-type Line array{target:int,value:int,flow:int,swing:int,priceStock?:int}
 * @phpstan-type Band 'scarce'|'low'|'plenty'
 * @phpstan-type PublicQuote array{buy:int,sell:int,stockBand:Band,roomBand:Band}
 * @phpstan-type Rules array{stockBands:array{lowAtPercent:int,plentyAtPercent:int},tiers:list<array{name:string,reserve:int,swing:int,flow:int}>,baseMinor:array<string,int>,tickSeconds:int,spread:int,startingPurseMinor:int}
 * @phpstan-type Good array{id:string,name:string,unitMassKg:int,class:string,baseMinor:int,reservePercent:int}
 * @phpstan-type Trade array{export:string,import:string,staples:list<string>,makes:list<string>,wants:list<string>}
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
            $lines[$id] = [
                'target' => max(2, intdiv($reserve * (100 - $bias + $code % 15 - 7), 100)),
                'value' => intdiv(($good['baseMinor'] ?? $this->rules['baseMinor'][$id]) * (100 + $bias + $code % 11 - 5), 100),
                'flow' => $tier['flow'], 'swing' => $tier['swing'],
            ];
        }

        return $lines;
    }

    /**
     * Posted price of one unit for the half-hour: buy prices round up, sell prices down.
     *
     * @param Line $line
     */
    public function unit(array $line, bool $buy): int
    {
        $target = $line['target'];
        $den = 10000 * $target;
        $basis = $line['priceStock'] ?? $target;
        $scaled = $line['value'] * (100 * $target + $line['swing'] * ($target - $basis)) * (100 + ($buy ? 1 : -1) * $this->rules['spread']);

        return intdiv($scaled + ($buy ? $den - 1 : 0), $den);
    }

    /** Public prices expose neither physical quantities nor the internal pricing balance.
     *
     * @param Line $line
     *
     * @return PublicQuote
     */
    public function publicQuote(array $line, int $stock): array
    {
        $target = $line['target'];

        return [
            'buy' => $this->unit($line, true), 'sell' => $this->unit($line, false),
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
    public function mid(array $line): int
    {
        return intdiv($this->unit($line, true) + $this->unit($line, false), 2);
    }

    /** @param Line $line */
    public function recover(array $line, int $units, int $ticks): int
    {
        $diff = $line['target'] - $units;

        return $units + ($diff <=> 0) * min(abs($diff), max(0, $ticks) * $line['flow']);
    }

    /**
     * Follow the closing balance by at most one twentieth of the reserve per tick.
     * After 60 ticks even a full swing and a return to equilibrium have been covered.
     *
     * @param Line $line
     */
    public function priceStock(array $line, int $balance, int $basis, int $ticks): int
    {
        $target = $line['target'];
        $step = intdiv($target + 19, 20);
        for ($i = max(0, $ticks - 60); $i < $ticks; ++$i) {
            $close = max(0, min(2 * $target, $this->recover($line, $balance, $i)));
            $basis += max(-$step, min($step, $close - $basis));
        }

        return $basis;
    }

    /** @param Line $line */
    public function quote(array $line, int $stock, bool $buy, int $units): ?int
    {
        $target = $line['target'];
        if ($units < 1 || ($buy ? $stock < $units : $stock + $units > 2 * $target)) {
            return null;
        }

        return $units * $this->unit($line, $buy);
    }
}
