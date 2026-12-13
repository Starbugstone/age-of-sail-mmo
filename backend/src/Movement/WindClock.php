<?php

declare(strict_types=1);

namespace App\Movement;

/**
 * Plays shared/data/ocean/lab-weather.json as a step forecast keyed to UTC
 * (docs/movement-sync.md#planner-server), so every browser sees the same wind at the same time.
 *
 * @phpstan-type ForecastEntry array{atSec: int, sea: string, windFromDeg: float, windKn: float}
 */
final class WindClock
{
    /** @param non-empty-list<ForecastEntry> $forecast sorted by atSec, the first at 0 */
    public function __construct(private readonly int $periodSec, private readonly array $forecast)
    {
        if ($periodSec <= 0 || 0 !== $forecast[0]['atSec']) {
            throw new \InvalidArgumentException('The forecast needs a positive period and an entry at 0 s.');
        }
    }

    public function at(int $nowMs): Wind
    {
        $periodMs = $this->periodSec * 1000;
        $cycle = intdiv($nowMs, $periodMs) - ($nowMs < 0 && 0 !== $nowMs % $periodMs ? 1 : 0);
        $withinMs = $nowMs - $cycle * $periodMs;
        $index = 0;
        foreach ($this->forecast as $i => $entry) {
            if ($entry['atSec'] * 1000 <= $withinMs) {
                $index = $i;
            }
        }
        $entry = $this->forecast[$index];
        $next = $this->forecast[$index + 1] ?? null;
        $nextChangeMs = $cycle * $periodMs + (null === $next ? $periodMs : $next['atSec'] * 1000);

        return new Wind($cycle * \count($this->forecast) + $index, $entry['windFromDeg'], $entry['windKn'], $entry['sea'], $nextChangeMs);
    }
}
