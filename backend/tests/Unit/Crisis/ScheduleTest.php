<?php

declare(strict_types=1);

namespace App\Tests\Unit\Crisis;

use App\Crisis\Schedule;
use PHPUnit\Framework\TestCase;

/**
 * The schedule and the prices of a town crisis agree with the browser's solo rules (crisisRules.ts):
 * both pin crisis-parity.json.
 *
 * @phpstan-import-type Crisis from Schedule
 * @phpstan-import-type Stage from Schedule
 * @phpstan-import-type Line from \App\Market\MarketRules
 *
 * @phpstan-type Parity array{from:int,step:int,line:Line,schedule:list<array{seed:int|null,rows:list<list<int|string>|null>}>,lines:list<array{Stage,string,bool,int,int,string|null}>}
 */
final class ScheduleTest extends TestCase
{
    private static function dir(): string
    {
        return \dirname(__DIR__, 4).'/shared/data';
    }

    /** @return Parity */
    private static function parity(): array
    {
        /** @var Parity */
        return json_decode((string) file_get_contents(self::dir().'/economy/crisis-parity.json'), true, 32, \JSON_THROW_ON_ERROR);
    }

    public function testTheScheduleMatchesTheBrowser(): void
    {
        $parity = self::parity();
        foreach ($parity['schedule'] as ['seed' => $seed, 'rows' => $rows]) {
            $schedule = new Schedule(self::dir(), $seed);
            foreach ($rows as $i => $row) {
                $crisis = $schedule->at($parity['from'] + $i * $parity['step']);
                self::assertSame($row, null === $crisis ? null : array_values($crisis), 'Row '.$i);
            }
        }
        self::assertNull((new Schedule(self::dir(), null, false))->at((int) $parity['from'] + 120), 'Switched off, every hour is quiet.');
    }

    public function testTheMarketLinesMatchTheBrowser(): void
    {
        $parity = self::parity();
        $schedule = new Schedule(self::dir());
        foreach ($parity['lines'] as [$stage, $good, $own, $value, $reserve, $cause]) {
            $line = $schedule->dress('fever', $stage, $good, $parity['line'], $own);
            self::assertSame([$value, $reserve, $cause], [$line['value'], $line['residentReserve'] ?? 0, $line['cause'] ?? null], $stage.' '.$good);
        }
    }

    public function testNoTownIsStruckTwiceRunning(): void
    {
        $schedule = new Schedule(self::dir(), 99);
        $last = '';
        for ($tick = 1_000_000, $seen = 0; $seen < 300; $tick += $schedule->config['cycleTicks'], ++$seen) {
            $port = $schedule->at($tick)['port'] ?? null;
            if (null === $port) {
                $tick += 72 - $schedule->config['cycleTicks'];
                continue;
            }
            self::assertNotSame($last, $port);
            $last = $port;
        }
    }

    public function testTheGoalGrowsWithTheCaptainsWithinBounds(): void
    {
        $schedule = new Schedule(self::dir());
        self::assertSame([180, 180, 360, 1260, 1260], array_map($schedule->goal(...), [0, 4, 5, 28, 5000]));
        self::assertSame(28, $schedule->counted());
    }
}
