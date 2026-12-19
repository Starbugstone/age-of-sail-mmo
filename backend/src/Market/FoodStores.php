<?php

declare(strict_types=1);

namespace App\Market;

/** @phpstan-import-type Line from MarketRules */
final class FoodStores
{
    public const IDS = ['fresh-fish', 'grain', 'salted-fish'];

    /**
     * Allocate by fullness. Redistribute rounding remainders and demand beyond any store's
     * stock, breaking ties in commodity order. Negative balances are merchant commitments.
     *
     * @param array<string,int>  $units
     * @param array<string,Line> $lines
     *
     * @return array<string,int>
     */
    public static function consume(array $units, array $lines, int $need): array
    {
        while ($need > 0) {
            $weights = [];
            foreach ($lines as $id => $line) {
                if ($units[$id] > 0) {
                    $weights[$id] = intdiv(10000 * $units[$id], $line['target']);
                }
            }
            if (!$weights) {
                break;
            }
            $sum = array_sum($weights);
            $remaining = $need;
            $best = null;
            $largest = -1;
            foreach ($weights as $id => $weight) {
                $take = min($units[$id], intdiv($weight * $need, $sum));
                $units[$id] -= $take;
                $remaining -= $take;
                $fraction = $weight * $need % $sum;
                if ($units[$id] && $fraction > $largest) {
                    $best = $id;
                    $largest = $fraction;
                }
            }
            if ($remaining && null !== $best) {
                --$units[$best];
                --$remaining;
            }
            $need = $remaining;
        }

        return $units;
    }

    /** @param Line $line
     * @param array<string,mixed> $row
     *
     * @return Line
     */
    public static function policy(array $line, array $row): array
    {
        return [
            'target' => (int) ($row['reserve_units'] ?? $line['target']),
            'value' => (int) ($row['base_minor'] ?? $line['value']),
            'flow' => (int) ($row['recovery_units'] ?? $line['flow']),
            'swing' => $line['swing'],
        ];
    }
}
