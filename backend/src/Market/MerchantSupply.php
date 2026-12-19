<?php

declare(strict_types=1);

namespace App\Market;

/**
 * Scheduled freight gradually draws down the origin and supplies the next stop.
 * Other calls contribute short-lived lots less their expected value.
 * Mirrored in atlas/merchantSupply.ts and tools/economy/route-profit.mjs.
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
     * @param array<int,array<int,int>> $manifest paired shipment sizes by route and call kind
     * @param callable(int):int|null    $delay    unloading delay in ms at the scheduled call
     * @param iterable<Stream>          $streams  the trading-call streams of one good at one port
     */
    public static function units(iterable $streams, int $lot, int $nowMs, int $windowMs, array $manifest = [], int $peak = 0, int $duration = 0, int $cap = 0, ?callable $delay = null): int
    {
        $sum = $freight = 0;
        /** @var array<int,array{0:int,1:int}> $expected per route: signed lot-milliseconds and cycle */
        $expected = [];
        foreach ($streams as [$ship, $kind, $offset, $cycle, $sign, $fromMs, $toMs, $route]) {
            $units = $manifest[$route][$kind] ?? 0;
            $span = $units ? $duration : $windowMs;
            $wait = $sign > 0 ? $delay : null;
            $from = max($nowMs - $span - ($wait ? SupplyWeather::STORM_MS : 0), $fromMs);
            $to = min($nowMs, $toMs);
            if ($to <= $from) {
                continue;
            }
            for ($k = self::floorDiv($from + $offset, $cycle) + 1, $last = self::floorDiv($to + $offset, $cycle); $k <= $last; ++$k) {
                $call = $k * $cycle - $offset;
                $age = $nowMs - $call - ($wait ? $wait($call) : 0);
                if ($age < 0 || $age >= $span) {
                    continue;
                }
                if ($units) {
                    [$n, $d] = $age < $peak ? [$age, $peak] : [$duration - $age, $duration - $peak];
                    $freight += $sign * intdiv($units * $n + intdiv($d, 2), $d);
                    continue;
                }
                $sum += $sign * (self::fnv1a32($ship.'/'.$kind.'/'.$k) % ($lot + 1));
            }
            if ($units) {
                continue;
            }
            // Keep the normal expected volume, even while actual cargo is waiting.
            $from = max($nowMs - $span, $fromMs);
            if ($to <= $from) {
                continue;
            }
            $expected[$route] = [($expected[$route][0] ?? 0) + $sign * ($to - $from) * $lot, $cycle];
        }
        $mean = 0;
        foreach ($expected as [$num, $cycle]) {
            // A call is worth lot / 2 on average, and each stream calls once per cycle: num / (2 × cycle), rounded half away from zero.
            $mean += ($num <=> 0) * intdiv(2 * abs($num) + 2 * $cycle, 4 * $cycle);
        }

        return $sum - $mean + max(-$cap, min($cap, $freight));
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
