<?php

declare(strict_types=1);

namespace App\Movement;

/** Leave sailing room on one round trip. Only the next speed can change.
 * The old position, departure and cargo history are already public.
 */
final class MerchantSpacing
{
    private const GAP_MS = 16000; // About 72 m at the surveyed 4.5 m/s.
    private const MAX_TRIM = 10; // Percentage points of timetable speed per forecast.

    /**
     * @param array<int,array{int,int}> $ships ship number => [sailing clock including phase, wind pace]
     *
     * @return array<int,int> pace by ship number
     */
    public static function paces(int $cycleMs, int $intervalMs, array $ships): array
    {
        $step = intdiv($intervalMs, 100);
        $rates = [];
        $targets = [];
        foreach ($ships as $id => [$clock, $pace]) {
            $rates[$id] = $pace;
            $targets[] = ($clock + $pace * $step) % $cycleMs;
        }
        if (count($ships) < 2 || !$step) {
            return $rates;
        }

        // A faster ship can catch another during this forecast. Reserve space at
        // the next publication, when matching winds would otherwise lock them together.
        $ids = array_keys($ships);
        array_multisort($targets, SORT_DESC, SORT_NUMERIC, $ids, SORT_ASC, SORT_NUMERIC);
        $gap = min(self::GAP_MS, intdiv($cycleMs, 2 * count($ships)));
        $ahead = $cycleMs + $gap;
        // Work back from the leading ship. A second lap carries the last
        // reservation across the home quay, including when a group straddles it.
        for ($lap = 0; $lap < 2; ++$lap) {
            foreach ($ids as $i => $id) {
                $need = max(0, $targets[$i] + $gap - $ahead);
                $trim = min(intdiv($need + $step - 1, $step), self::MAX_TRIM, intdiv($ships[$id][1], 3));
                $rates[$id] = $ships[$id][1] - $trim;
                $ahead = $targets[$i] - $trim * $step;
            }
            $ahead += $cycleMs;
        }

        return $rates;
    }
}
