<?php

declare(strict_types=1);

namespace EconomyTrial;

use App\Economy\CommandInput;
use App\Market\FoodStores;
use App\Market\MarketRules;

/** In-memory equivalent of PortMarket::project without admins or database writes. */
final class Market
{
    private array $balances = [];
    private array $boards = [];
    private array $ranks = [];
    public int $orders = 0;
    public int $paid = 0;
    public int $received = 0;
    public array $taken = [];
    public array $landed = [];

    public function __construct(private readonly MarketRules $rules)
    {
    }

    /** Carry the underlying balance forward, never yesterday's projected merchant stock. */
    public function open(array $frame): void
    {
        ['port' => $port, 'rank' => $rank, 'tick' => $tick] = $frame;
        $rows = $this->balances[$port] ?? [];
        $food = $this->rules->food($port, $rank, $tick, $rows, $frame['weather']);
        $list = [];
        foreach ($frame['lines'] as $id => $line) {
            $row = $rows[$id] ?? null;
            $units = $food[$id] ?? ($row
                ? $this->rules->advance($port, $rank, $id, $row['units'], $row['tick'], $tick)
                : $this->rules->rest($port, $rank, $id, $tick));
            $this->balances[$port][$id] = compact('tick', 'units');
            $merchant = $frame['merchant'][$id];
            $stock = max(0, min(2 * $line['target'], $units + $merchant));
            $list[$id] = compact('line', 'stock', 'merchant');
        }
        $this->ranks[$port] = $rank;
        $this->boards[$port] = $this->rules->priceFood($list, $rank);
    }

    public function board(string $port): array
    {
        return $this->boards[$port];
    }

    public function room(string $port, string $good): int
    {
        $item = $this->boards[$port][$good];

        return 2 * $item['line']['target'] - $item['stock'];
    }

    /** Largest affordable order, including the premium on scarce food. */
    public function affordable(string $port, string $id, int $cash, int $freeKg): int
    {
        ['line' => $line, 'stock' => $stock] = $this->boards[$port][$id];
        $hi = min(MarketRules::available($line, $stock), intdiv($freeKg, $this->rules->unitMassKg($id)));
        $lo = 0;
        while ($lo < $hi) {
            $q = intdiv($lo + $hi + 1, 2);
            if ($this->rules->quote($line, $stock, true, $q) <= $cash) {
                $lo = $q;
            } else {
                $hi = $q - 1;
            }
        }

        return $lo;
    }

    /** Compare one-cargo loads at today's prices, without reserving the far stall.
     * Use the same suggested share of profitable units as the trade desk. */
    public function choose(string $from, string $to, int $cash, int $freeKg): ?array
    {
        $best = null;
        $profit = 0;
        foreach ($this->boards[$from] as $id => $a) {
            $b = $this->boards[$to][$id] ?? null;
            if (!$b) {
                continue;
            }
            $hi = min($this->room($to, $id), $this->affordable($from, $id, $cash, $freeKg));
            $lo = 0;
            while ($lo < $hi) {
                $q = intdiv($lo + $hi + 1, 2);
                $ask = $this->rules->unit($a['line'], $a['stock'] - $q + 1, true);
                $bid = $this->rules->unit($b['line'], $b['stock'] + $q - 1, false);
                if ($bid > $ask) {
                    $lo = $q;
                } else {
                    $hi = $q - 1;
                }
            }
            if ($lo > 0) {
                $lo = $this->rules->suggestedLoad($lo, $a['line']['target'], $b['line']['target']);
                $margin = $this->rules->quote($b['line'], $b['stock'], false, $lo)
                    - $this->rules->quote($a['line'], $a['stock'], true, $lo);
                if ($margin > $profit) {
                    $profit = $margin;
                    $best = [$id, $lo];
                }
            }
        }

        return $best;
    }

    /** Immediate fill from the current board. The caller checks purse and hold. */
    public function fill(string $port, string $id, int $units, bool $buy): int
    {
        $list = $this->boards[$port];
        $item = $list[$id];
        $total = $this->rules->quote($item['line'], $item['stock'], $buy, $units);
        if (null === $total || null === CommandInput::quantity($units)) {
            throw new \LogicException('Invalid trial order');
        }
        ++$this->orders;
        if ($buy) {
            $this->paid += $total;
            $this->taken[$id] = ($this->taken[$id] ?? 0) + $units;
        } else {
            $this->received += $total;
            $this->landed[$id] = ($this->landed[$id] ?? 0) + $units;
        }
        $list[$id]['stock'] += $buy ? -$units : $units;
        // A food order checkpoints every listed substitute, including a clamped balance.
        $food = in_array($id, FoodStores::IDS, true);
        foreach ($food ? FoodStores::IDS : [$id] as $key) {
            if (isset($list[$key])) {
                $this->balances[$port][$key]['units'] = $list[$key]['stock'] - $list[$key]['merchant'];
                unset($list[$key]['line']['cause']);
            }
        }
        $this->boards[$port] = $food ? $this->rules->priceFood($list, $this->ranks[$port]) : $list;

        return $total;
    }
}
