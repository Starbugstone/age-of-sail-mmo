<?php

declare(strict_types=1);

namespace App\Market;

/**
 * NPC merchant calls as real stock (docs/economy.md#merchant-supply). Each trading call delivers or
 * takes a lot of 0..lot units, drawn from a hash of the ship, the kind of call and its number, so
 * the size is the same for every reader. A lot stays in the stock for the window after its call:
 * the town sells a delivery on, or makes good a departure, within that time. The town's own
 * making and using over the window (the calls' expected value) is subtracted, so a line still
 * averages its target and only the timing and size of real calls move it.
 *
 * Pure: a function of the streams and the time, with no reset at the half-hour, so a price never
 * jumps at :00 or :30. The browser mirrors it in atlas/merchantSupply.ts (merchant-parity.json).
 *
 * @phpstan-type Stream array{0:int,1:int,2:int,3:int,4:int,5:int,6:int,7:int}
 *                      ship, kind (0 home departure, 1 home arrival, 2 far departure, 3 far arrival),
 *                      offset (a call happens when time + offset is a multiple of the cycle),
 *                      cycle (ms), sign (−1 departure, +1 arrival), from and to (ms the ship trades), route
 */
final class MerchantSupply
{
    /** The most a call carries: lotPercent of the line's target, rounded, at least one unit. */
    public static function lot(int $target, int $lotPercent): int
    {
        return max(1, intdiv($target * $lotPercent + 50, 100));
    }

    /**
     * Merchant units on one line at `nowMs`: lots delivered (+) and taken (−) by calls in the window
     * (nowMs − windowMs, nowMs], less their expected value over the same time, rounded per lane.
     *
     * @param iterable<Stream> $streams the trading-call streams of one good at one port
     */
    public static function units(iterable $streams, int $lot, int $nowMs, int $windowMs): int
    {
        $sum = 0;
        /** @var array<int,array{0:int,1:int}> $expected per route: signed lot-milliseconds and cycle */
        $expected = [];
        foreach ($streams as [$ship, $kind, $offset, $cycle, $sign, $fromMs, $toMs, $route]) {
            $from = max($nowMs - $windowMs, $fromMs);
            $to = min($nowMs, $toMs);
            if ($to <= $from) {
                continue;
            }
            for ($k = self::floorDiv($from + $offset, $cycle) + 1, $last = self::floorDiv($to + $offset, $cycle); $k <= $last; ++$k) {
                $sum += $sign * (self::fnv1a32($ship.'/'.$kind.'/'.$k) % ($lot + 1));
            }
            $expected[$route] = [($expected[$route][0] ?? 0) + $sign * ($to - $from) * $lot, $cycle];
        }
        $mean = 0;
        foreach ($expected as [$num, $cycle]) {
            // A call is worth lot / 2 on average, and each stream calls once per cycle: num / (2 × cycle), rounded half away from zero.
            $mean += ($num <=> 0) * intdiv(2 * abs($num) + 2 * $cycle, 4 * $cycle);
        }

        return $sum - $mean;
    }

    private static function floorDiv(int $a, int $b): int
    {
        $q = intdiv($a, $b);

        return ($a % $b < 0) ? $q - 1 : $q;
    }

    /** Unsigned 32-bit FNV-1a, bit for bit as atlas/fishing.ts fnv1a32. */
    private static function fnv1a32(string $s): int
    {
        $h = 0x811C9DC5;
        for ($i = 0, $n = \strlen($s); $i < $n; ++$i) {
            $h = (($h ^ \ord($s[$i])) * 0x01000193) & 0xFFFFFFFF;
        }

        return $h;
    }
}
