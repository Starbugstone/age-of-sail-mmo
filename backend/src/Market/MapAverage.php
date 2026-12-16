<?php

declare(strict_types=1);

namespace App\Market;

/**
 * The map-wide average of each good, balanced by what towns do with it
 * (docs/economy.md#map-average-and-clues). The towns that sell a good cheap (their export, or a
 * good they make), the towns that pay dear for it (their import, or a good they want) and the
 * towns that only trade it are averaged apart, then across the groups present. A plain mean over
 * towns would read as the buyers' price for a regional good, which a few towns make and many
 * want: every "wanted" price would sit at the average. Exact in integers, so the browser's copy
 * (tradeIndex.ts) agrees to the soldo.
 */
final class MapAverage
{
    /** A town's side of the trade in a good (MarketRules::side). */
    public const CHEAP = 0;
    public const PLAIN = 1;
    public const DEAR = 2;

    /** @var array<string,array<int,array{count:int,sums:array<string,int>}>> by good, then side */
    private array $groups = [];

    /** @param array<string,int> $values the figures to average, by name */
    public function add(string $good, int $side, array $values): void
    {
        $group = $this->groups[$good][$side] ?? ['count' => 0, 'sums' => []];
        ++$group['count'];
        foreach ($values as $field => $value) {
            $group['sums'][$field] = ($group['sums'][$field] ?? 0) + $value;
        }
        $this->groups[$good][$side] = $group;
    }

    /** @return list<string> */
    public function goods(): array
    {
        return array_keys($this->groups);
    }

    /** How many towns trade the good. */
    public function ports(string $good): int
    {
        return array_sum(array_column($this->groups[$good] ?? [], 'count'));
    }

    /** The mean of the groups' means of one figure, rounded half up; 0 when no town trades the good. */
    public function mean(string $good, string $field): int
    {
        $groups = array_values($this->groups[$good] ?? []);
        if ([] === $groups) {
            return 0;
        }
        $all = 1;
        foreach ($groups as $group) {
            $all *= $group['count'];
        }
        $sum = 0;
        foreach ($groups as $group) {
            $sum += ($group['sums'][$field] ?? 0) * intdiv($all, $group['count']);
        }
        $den = \count($groups) * $all;

        return intdiv(2 * $sum + $den, 2 * $den);
    }
}
