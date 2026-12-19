<?php

declare(strict_types=1);

namespace EconomyTrial;

use App\Market\CostBasis;

final class Captain
{
    public int $cash;
    public string $port;
    public int $ready;
    public int $sailed = 0;
    public int $laden = 0;
    public int $waits = 0;
    public int $losses = 0;
    public int $profit = 0;
    public int $caught = 0;
    public int $pending = 0;
    public int $basis = 0;
    public int $units = 0;
    public string $good = 'fresh-fish';

    public function __construct(
        public readonly int $route,
        public readonly string $role,
        public readonly int $initial,
        string $port,
        int $ready,
    ) {
        $this->cash = $initial;
        $this->port = $port;
        $this->ready = $ready;
    }

    /** At most one departure per bell. A stall at capacity leaves unsold cargo aboard. */
    public function act(Sea $sea, Market $market, int $at): void
    {
        if ($this->pending) {
            $this->units = $this->pending;
            $this->caught += $this->pending;
            $this->pending = 0;
        }
        if ($this->units) {
            $sale = min($this->units, $market->room($this->port, $this->good));
            if ($sale) {
                $total = $market->fill($this->port, $this->good, $sale, false);
                $cost = CostBasis::share($this->basis, $this->units, $sale);
                $this->basis -= $cost;
                $this->cash += $total;
                $this->profit += $total - $cost;
                $this->losses += (int) ($total < $cost);
                $this->units -= $sale;
            }
            if ($this->units) {
                ++$this->waits;

                return;
            }
        }
        ++$this->sailed;
        $capacity = (int) $sea->hull->cargoCapacityKg;
        if ('fisher' === $this->role) {
            [$this->ready, $this->pending] = $sea->fish($this->port, $at);
            if ($this->pending * $sea->rules->unitMassKg($this->good) > $capacity) {
                throw new \LogicException('Catch exceeds capacity');
            }

            return;
        }

        $route = $sea->routes[$this->route];
        $reverse = $route['b'] === $this->port;
        $to = $reverse ? $route['a'] : $route['b'];
        $load = $market->choose($this->port, $to, $this->cash, $capacity);
        $kg = 0;
        if ($load) {
            ++$this->laden;
            [$this->good, $this->units] = $load;
            $this->basis = $market->fill($this->port, $this->good, $this->units, true);
            $this->cash -= $this->basis;
            $kg = $sea->rules->mass([$this->good => $this->units]);
            if ($this->cash < 0 || $kg > $capacity) {
                throw new \LogicException('Unfunded or overweight cargo');
            }
        }
        $this->ready = $sea->arrive($reverse ? array_reverse($route['line']) : $route['line'], $at, $kg);
        $this->port = $to;
    }
}

final class Fleet
{
    // One group of ten on the same corridors in each replication.
    public const COHORT = [
        [229, 'merchant'], [229, 'merchant'], [37, 'merchant'], [1051, 'wealthy'],
        [191, 'merchant'], [362, 'merchant'], [25, 'merchant'], [1051, 'merchant'],
        [229, 'fisher'], [25, 'fisher'],
    ];
    private Market $market;
    private int $famished = 0;
    private int $empty = 0;
    /** @var list<Captain> */
    private array $captains = [];

    public function __construct(private readonly Sea $sea, int $count, int $wealth = 10)
    {
        $this->market = new Market($sea->rules);
        for ($i = 0; $i < $count; ++$i) {
            [$route, $role] = self::COHORT[$i % count(self::COHORT)];
            $initial = $sea->rules->grant() * ('wealthy' === $role ? $wealth : 1);
            $start = $sea->start + (crc32("start/$i") % 12) * $sea->step;
            $this->captains[] = new Captain($route, $role, $initial, $sea->routes[$route]['a'], $start);
        }
    }

    public function bell(int $at, array $frames): void
    {
        foreach ($frames as $frame) {
            $this->market->open($frame);
        }
        // Simultaneous commands take turns in reproducible, changing order.
        $queue = [];
        foreach ($this->captains as $i => $captain) {
            if ($captain->ready <= $at) {
                $queue[] = [crc32("$i/$at"), $i];
            }
        }
        sort($queue);
        foreach ($queue as [, $i]) {
            $this->captains[$i]->act($this->sea, $this->market, $at);
        }
        foreach ($frames as $frame) {
            $board = $this->market->board($frame['port']);
            if ('Famished' === ($board['grain']['line']['cause'] ?? null)) {
                ++$this->famished;
                $this->empty += (int) (0 === ($board['grain']['stock'] + $board['fresh-fish']['stock'] + ($board['salted-fish']['stock'] ?? 0)));
            }
        }
    }

    public function report(): array
    {
        if (!$this->captains) {
            return ['famishedBells' => $this->famished, 'emptyBells' => $this->empty];
        }
        $market = $this->market;
        $groups = $net = $marketHold = [];
        $caught = $opening = $closing = $profit = $inventory = 0;
        foreach ($this->captains as $c) {
            $opening += $c->initial;
            $closing += $c->cash;
            $profit += $c->profit;
            $inventory += $c->basis;
            $net[] = $c->cash + $c->basis;
            if ($c->cash + $c->basis !== $c->initial + $c->profit) {
                throw new \LogicException('Captain books do not balance');
            }
            $marketHold[$c->good] = ($marketHold[$c->good] ?? 0) + $c->units;
            $caught += $c->caught;
            $trade = 'fisher' !== $c->role;
            $key = $this->sea->routes[$c->route]['from'];
            $groups[$c->role][] = $c;
            $groups[($trade ? 'trade/' : 'fish/').$key][] = $c;
            if ($trade) {
                $groups['allTraders'][] = $c;
            }
        }
        $supply = $market->taken;
        $supply['fresh-fish'] = ($supply['fresh-fish'] ?? 0) + $caught;
        foreach ($supply + $market->landed + $marketHold as $id => $_) {
            if (($supply[$id] ?? 0) !== ($market->landed[$id] ?? 0) + ($marketHold[$id] ?? 0)) {
                throw new \LogicException("Lost cargo $id");
            }
        }
        if ($opening + $market->received - $market->paid !== $closing || $closing + $inventory !== $opening + $profit) {
            throw new \LogicException('Fleet books do not balance');
        }
        rsort($net);
        $leaders = array_sum(array_slice($net, 0, intdiv(count($net), 10)));
        $summary = [];
        foreach ($groups as $label => $group) {
            $n = count($group);
            $sum = static fn ($field) => array_sum(array_column($group, $field));
            $sailed = $sum('sailed');
            $realised = $sum('profit');
            $summary[$label] = [
                'captains' => $n, 'departures' => $sailed, 'loaded' => $sum('laden'),
                'waitBells' => $sum('waits'), 'lossFills' => $sum('losses'),
                'caught' => $sum('caught'), 'profit' => $realised,
                'meanProfit' => round($realised / $n, 1),
                'meanPerDeparture' => $sailed ? round($realised / $sailed, 1) : null,
            ];
        }

        return [
            'captains' => count($net), 'orders' => $market->orders, 'opening' => $opening,
            'sales' => $market->received, 'purchases' => $market->paid, 'closing' => $closing,
            'holdAtCost' => $inventory, 'realisedProfit' => $profit,
            'topDecilePercent' => round(100 * $leaders / ($closing + $inventory), 2),
            'famishedBells' => $this->famished, 'emptyBells' => $this->empty,
            'purchasedUnits' => $market->taken, 'soldUnits' => $market->landed,
            'groups' => $summary,
        ];
    }
}
