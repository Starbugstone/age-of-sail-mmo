<?php

declare(strict_types=1);

namespace App\Market;

/**
 * @phpstan-type Line array{target:int,value:int,flow:int,swing:int,priceStock?:int}
 * @phpstan-type Rules array{tiers:list<array{reserve:int,swing:int,flow:int}>,baseMinor:array<string,int>,specialties:array<string,array{string,string}>,tickSeconds:int,spread:int,startingPurseMinor:int}
 */
final class MarketRules
{
    /** @var Rules */
    private array $rules;
    /** @var array<string,int> */
    private array $mass = [];

    public function __construct(string $sharedDataDir)
    {
        /** @var Rules $rules */
        $rules = json_decode((string) file_get_contents($sharedDataDir.'/economy/coastal-markets.json'), true, 32, \JSON_THROW_ON_ERROR);
        $this->rules = $rules;
        /** @var array{commodities:list<array{id:string,unitMassKg:int}>} $data */
        $data = json_decode((string) file_get_contents($sharedDataDir.'/economy/commodities.json'), true, 32, \JSON_THROW_ON_ERROR);
        foreach ($data['commodities'] as $c) {
            $this->mass[$c['id']] = $c['unitMassKg'];
        }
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

    /** @return array<string,Line> */
    public function lines(string $port, int $rank): array
    {
        $seed = (int) substr($port, 3);
        $ids = array_keys($this->rules['baseMinor']);
        $n = count($ids);
        $i = $seed % $n;
        $j = ($i + 1 + intdiv($seed, $n) % ($n - 1)) % $n;
        [$supply,$demand] = $this->rules['specialties'][$port] ?? [$ids[$i], $ids[$j]];
        $tier = $this->rules['tiers'][$rank - 1];
        $lines = [];
        foreach ($ids as $index => $id) {
            $code = intdiv($seed, 13) + $index * 37;
            $bias = $id === $supply ? -22 : ($id === $demand ? 25 : 0);
            $lines[$id] = [
                'target' => intdiv($tier['reserve'] * (100 - $bias + $code % 15 - 7), 100),
                'value' => intdiv($this->rules['baseMinor'][$id] * (100 + $bias + $code % 11 - 5), 100),
                'flow' => $tier['flow'], 'swing' => $tier['swing'],
            ];
        }

        return $lines;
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
        $den = 10000 * $target;
        $basis = $line['priceStock'] ?? $target;
        $scaled = $line['value'] * (100 * $target + $line['swing'] * ($target - $basis)) * (100 + ($buy ? 1 : -1) * $this->rules['spread']);

        return $units * intdiv($scaled + ($buy ? $den - 1 : 0), $den);
    }
}
