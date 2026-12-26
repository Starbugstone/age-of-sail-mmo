<?php

declare(strict_types=1);

namespace App\Market;

/**
 * Trade leads: where a good bought here, or a stack already aboard, sells for the most
 * (docs/economy.md#trade-leads). An exact mirror of frontend/apps/ocean-lab/src/atlas/leads.ts,
 * pinned by shared/data/economy/leads-parity.json, so solo play and the online endpoint rank the
 * same buyers for the same inputs. Pure and integer-only, in soldi.
 *
 * The destination is priced along its own curve (a big sale earns less per unit) and capped by
 * the room left below twice its reserve. New orders between very different-sized markets use a
 * smaller suggestion. The ladder retains the last unit whose resale price beats its cost here.
 *
 * @phpstan-import-type Line from MarketRules
 * @phpstan-import-type Band from MarketRules
 * @phpstan-import-type Leads from MarketRules
 *
 * @phpstan-type Listing array{line:Line,stock:int}
 * @phpstan-type Origin array{kind:'buy',listing:Listing,cap:int}|array{kind:'held',units:int,cost:int|null}
 * @phpstan-type Candidate array{port:string,km:int,listing:Listing}
 * @phpstan-type Ladder list<array{0:int,1:int}>
 * @phpstan-type Buyer array{port:string,km:int,sell:int,roomBand:Band,units:int,profitableUnits:int,cost:int|null,proceeds:int,profit:int|null,cap:int,ladder:Ladder}
 */
final class MarketLeads
{
    /** @var Leads */
    private readonly array $limits;

    /** @param Leads|null $limits null reads the tuning defaults (coastal-markets.json `leads`) */
    public function __construct(private readonly MarketRules $rules, ?array $limits = null)
    {
        $this->limits = $limits ?? $rules->leads();
    }

    /** @return Leads */
    public function limits(): array
    {
        return $this->limits;
    }

    /**
     * Units a purse can buy from this stock, at most `cap`: exact, since a larger order never costs
     * less. Mirrors `affordable` in markets.ts (the Max buy of `lotLimits`).
     *
     * @param Line $line
     */
    public function affordable(array $line, int $stock, int $purse, int $cap): int
    {
        return self::largest(max(0, min($cap, MarketRules::available($line, $stock))), fn (int $n): bool => $this->rules->quote($line, $stock, true, $n) <= $purse);
    }

    /**
     * Ladder quantities: 1, 2, 5, 10, 20, 50 … up to the cap, plus the proposed quantity and the cap.
     *
     * @return list<int>
     */
    public static function ladderUnits(int $cap, int $units, int $profitableUnits = 0): array
    {
        $set = [];
        for ($step = 1; $step <= $cap; $step *= 10) {
            foreach ([1, 2, 5] as $k) {
                if ($k * $step <= $cap) {
                    $set[$k * $step] = true;
                }
            }
        }
        if ($units >= 1) {
            $set[$units] = true;
        }
        if ($profitableUnits >= 1) {
            $set[$profitableUnits] = true;
        }
        if ($cap >= 1) {
            $set[$cap] = true;
        }
        $out = array_keys($set);
        sort($out);

        return $out;
    }

    /**
     * Proceeds for n units read from a ladder: exact on a rung, a straight line between rungs (below
     * the concave curve, so never more than the buyer pays) and flat past the last rung. 0 for n < 1.
     *
     * @param Ladder $ladder
     */
    public static function ladderProceeds(array $ladder, int $n): int
    {
        if ($n < 1 || [] === $ladder) {
            return 0;
        }
        $lo = [0, 0];
        foreach ($ladder as $rung) {
            if ($rung[0] === $n) {
                return $rung[1];
            }
            if ($rung[0] > $n) {
                return $lo[1] + intdiv(($rung[1] - $lo[1]) * ($n - $lo[0]), $rung[0] - $lo[0]);
            }
            $lo = $rung;
        }

        return $lo[1];
    }

    /**
     * One buyer's best trade for this origin, or null when not one unit pays.
     *
     * @param Origin    $origin
     * @param Candidate $buyer
     *
     * @return Buyer|null
     */
    public function evaluate(array $origin, array $buyer): ?array
    {
        ['line' => $line, 'stock' => $stock] = $buyer['listing'];
        $cap = max(0, min(self::originCap($origin), 2 * $line['target'] - $stock));
        if ($cap < 1) {
            return null;
        }
        // The margin of the n-th unit only falls: binary search for the last one that pays.
        $lo = self::largest($cap, fn (int $m): bool => $this->pays($origin, $m, $this->nthUnit($line, $stock, false, $m)));
        if ($lo < 1) {
            return null;
        }
        $profitableUnits = $lo;
        if ('buy' === $origin['kind']) {
            $lo = $this->rules->suggestedLoad($profitableUnits, $origin['listing']['line']['target'], $line['target']);
        }
        $proceeds = (int) $this->rules->quote($line, $stock, false, $lo);
        $cost = 'held' === $origin['kind'] && null === $origin['cost'] ? null : $this->costOf($origin, $lo);
        $posted = $this->rules->publicQuote($line, $stock);
        $ladder = [];
        foreach (self::ladderUnits($cap, $lo, $profitableUnits) as $n) {
            $ladder[] = [$n, (int) $this->rules->quote($line, $stock, false, $n)];
        }

        return [
            'port' => $buyer['port'], 'km' => $buyer['km'], 'sell' => $posted['sell'], 'roomBand' => $posted['roomBand'],
            'units' => $lo, 'profitableUnits' => $profitableUnits, 'cost' => $cost, 'proceeds' => $proceeds, 'profit' => null === $cost ? null : $proceeds - $cost,
            'cap' => $cap, 'ladder' => $ladder,
        ];
    }

    /**
     * Which candidates to price: in range, then the `evaluate` best posted sell prices above the
     * first unit's cost here, plus the `nearby` nearest of those, so a short hop is never dropped
     * for a dearer port across the sea. Nearest first.
     *
     * @param Origin          $origin
     * @param list<Candidate> $candidates
     *
     * @return list<Candidate>
     */
    public function shortlist(array $origin, array $candidates): array
    {
        $priced = [];
        foreach ($candidates as $c) {
            if ($c['km'] > $this->limits['rangeKm']) {
                continue;
            }
            $sell = $this->nthUnit($c['listing']['line'], $c['listing']['stock'], false, 1);
            if (null !== $sell && $this->pays($origin, 1, $sell)) {
                $priced[] = ['c' => $c, 'sell' => $sell];
            }
        }
        $dear = $priced;
        usort($dear, static fn (array $a, array $b): int => $b['sell'] <=> $a['sell'] ?: self::tie($a['c'], $b['c']));
        $near = $priced;
        usort($near, static fn (array $a, array $b): int => self::tie($a['c'], $b['c']));
        $out = [];
        foreach ([...\array_slice($dear, 0, $this->limits['evaluate']), ...\array_slice($near, 0, $this->limits['nearby'])] as $x) {
            $out[$x['c']['port']] = $x['c'];
        }
        $out = array_values($out);
        usort($out, static fn (array $a, array $b): int => self::tie($a, $b));

        return $out;
    }

    /**
     * The buyers a market shows for one good: the `keep` most profitable, then the best silver per
     * km if it is not already among them (a short hop). Held stacks with no recorded cost rank by
     * proceeds.
     *
     * @param Origin          $origin
     * @param list<Candidate> $candidates
     *
     * @return list<Buyer>
     */
    public function bestBuyers(array $origin, array $candidates): array
    {
        $priced = [];
        foreach ($this->shortlist($origin, $candidates) as $c) {
            $b = $this->evaluate($origin, $c);
            if (null !== $b && self::value($b) > 0) {
                $priced[] = $b;
            }
        }
        if ([] === $priced) {
            return [];
        }
        $top = $priced;
        usort($top, static fn (array $a, array $b): int => self::byValue($a, $b));
        $top = \array_slice($top, 0, $this->limits['keep']);
        $rate = $priced;
        usort($rate, static fn (array $a, array $b): int => self::byRate($a, $b));
        $hop = $rate[0];
        foreach ($top as $b) {
            if ($b['port'] === $hop['port']) {
                return $top;
            }
        }

        return [...$top, $hop];
    }

    /** Straight-line km between two positions in world metres, as `townKm` in leads.ts. */
    public static function km(float $ax, float $az, float $bx, float $bz): int
    {
        return (int) round(hypot($ax - $bx, $az - $bz) / 1000);
    }

    /**
     * Posted price of the n-th unit of an order at its own rounded price, or null past the stock or
     * the market's room (`nthUnit` in markets.ts).
     *
     * @param Line $line
     */
    private function nthUnit(array $line, int $stock, bool $buy, int $n): ?int
    {
        if ($buy ? MarketRules::available($line, $stock) < $n : $stock + $n > 2 * $line['target']) {
            return null;
        }

        return $this->rules->unit($line, $buy ? $stock - $n + 1 : $stock + $n - 1, $buy);
    }

    /**
     * Whether selling the n-th unit for `$gain` beats what it cost here. Bought: the n-th unit's own
     * price. Held: the stack's exact average (gain × units > paid), not its rounded cost share, whose
     * cent steps would make the margin rise and fall and mislead the search.
     *
     * @param Origin $origin
     */
    private function pays(array $origin, int $n, ?int $gain): bool
    {
        if (null === $gain) {
            return false;
        }
        if ('held' === $origin['kind']) {
            return null === $origin['cost'] ? $gain > 0 : $gain * $origin['units'] > $origin['cost'];
        }
        $cost = $this->nthUnit($origin['listing']['line'], $origin['listing']['stock'], true, $n);

        return null !== $cost && $gain > $cost;
    }

    /** @param Origin $origin */
    private function costOf(array $origin, int $n): ?int
    {
        if ('buy' === $origin['kind']) {
            return $this->rules->quote($origin['listing']['line'], $origin['listing']['stock'], true, $n);
        }

        return CostBasis::share($origin['cost'], $origin['units'], $n);
    }

    /** @param Origin $origin */
    private static function originCap(array $origin): int
    {
        return 'buy' === $origin['kind'] ? min($origin['cap'], MarketRules::available($origin['listing']['line'], $origin['listing']['stock'])) : $origin['units'];
    }

    /** @param Buyer $b */
    private static function value(array $b): int
    {
        return $b['profit'] ?? $b['proceeds'];
    }

    /**
     * Best first: more silver, then nearer, then port id.
     *
     * @param Buyer $a
     * @param Buyer $b
     */
    private static function byValue(array $a, array $b): int
    {
        return self::value($b) <=> self::value($a) ?: $a['km'] <=> $b['km'] ?: strcmp($a['port'], $b['port']) <=> 0;
    }

    /**
     * Silver per km, compared without division (km of 0 counts as 1).
     *
     * @param Buyer $a
     * @param Buyer $b
     */
    private static function byRate(array $a, array $b): int
    {
        return self::value($b) * max(1, $a['km']) <=> self::value($a) * max(1, $b['km']) ?: self::byValue($a, $b);
    }

    /**
     * Nearer first, then port id.
     *
     * @param Candidate $a
     * @param Candidate $b
     */
    private static function tie(array $a, array $b): int
    {
        return $a['km'] <=> $b['km'] ?: strcmp($a['port'], $b['port']) <=> 0;
    }

    /**
     * Largest n in [0, hi] for which ok(n) holds, given ok is true up to some point and false after.
     *
     * @param \Closure(int): bool $ok
     */
    private static function largest(int $hi, \Closure $ok): int
    {
        $lo = 0;
        while ($lo < $hi) {
            $m = intdiv($lo + $hi + 1, 2);
            if ($ok($m)) {
                $lo = $m;
            } else {
                $hi = $m - 1;
            }
        }

        return $lo;
    }
}
