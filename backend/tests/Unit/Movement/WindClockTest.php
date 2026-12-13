<?php

declare(strict_types=1);

namespace App\Tests\Unit\Movement;

use PHPUnit\Framework\TestCase;

final class WindClockTest extends TestCase
{
    public function testStepsThroughTheForecastKeyedToUtc(): void
    {
        $clock = MovementFixtures::data()->windClock();
        $t0 = MovementFixtures::T0;
        $cycle = intdiv($t0, 1080000);

        $first = $clock->at($t0);
        self::assertSame($cycle * 15, $first->rev);
        self::assertSame(['rev' => $cycle * 15, 'fromDeg' => 244.0, 'kn' => 13.0, 'sea' => 'breeze'], $first->toArray());
        self::assertSame($t0 + 60000, $first->nextChangeMs);
        self::assertSame($first->toArray(), $clock->at($t0 + 59999)->toArray());

        $second = $clock->at($t0 + 60000);
        self::assertSame($cycle * 15 + 1, $second->rev);
        self::assertSame(['rev' => $cycle * 15 + 1, 'fromDeg' => 275.0, 'kn' => 15.0, 'sea' => 'rough'], $second->toArray());
        self::assertSame($t0 + 120000, $second->nextChangeMs);

        // The last entry (1000 s) runs to the end of the cycle; the next cycle starts again at entry 0.
        $last = $clock->at($t0 + 1079999);
        self::assertSame($cycle * 15 + 14, $last->rev);
        self::assertSame('breeze', $last->sea);
        self::assertSame($t0 + 1080000, $last->nextChangeMs);
        self::assertSame(($cycle + 1) * 15, $clock->at($t0 + 1080000)->rev);
        self::assertEqualsWithDelta(13 * 1852 / 3600, $first->speedMs(), 1e-12);
    }
}
