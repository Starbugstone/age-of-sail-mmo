<?php

declare(strict_types=1);

namespace App\Tests\Unit\Kraken;

use App\Kraken\Schedule;
use PHPUnit\Framework\TestCase;

/**
 * A solo voyage works out where the Kraken are in the page
 * (frontend/apps/ocean-lab/src/atlas/kraken/schedule.ts). Both pin this
 * fixture. UPDATE_PARITY=1 rewrites it after a deliberate rule change.
 */
final class ScheduleParityTest extends TestCase
{
    private const FILE = __DIR__.'/../../../../shared/data/pve/kraken-schedule-parity.json';

    public function testTheGameFindsEveryKrakenWhereTheServerPutsHim(): void
    {
        $data = \dirname(__DIR__, 4).'/shared/data';
        $cases = [];
        foreach (['', 'test'] as $seed) {
            $rules = new Schedule($data, $seed);
            $period = $rules->rules['periodMs'];
            $day = 62345 * $period;
            // Both sides of each move, and the hours between, over several stays.
            foreach ([0, 1, $period / 2 - 1, $period / 2, $period - 1, $period, 7 * $period / 2, 5 * $period + 12345, 6 * $period, 11 * $period] as $after) {
                $now = $day + (int) $after;
                $cases[] = ['seed' => $seed, 'now' => $now, 'open' => $rules->open($now)];
            }
        }
        if (getenv('UPDATE_PARITY')) {
            file_put_contents(self::FILE, json_encode(['cases' => $cases], \JSON_PRETTY_PRINT | \JSON_THROW_ON_ERROR)."\n");
        }
        $fixture = json_decode((string) file_get_contents(self::FILE), true, 16, \JSON_THROW_ON_ERROR);
        self::assertSame($fixture, ['cases' => $cases]);
    }
}
