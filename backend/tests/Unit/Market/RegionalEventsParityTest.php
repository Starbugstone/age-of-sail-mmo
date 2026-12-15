<?php

declare(strict_types=1);

namespace App\Tests\Unit\Market;

use App\Market\MarketRules;
use PHPUnit\Framework\TestCase;

/**
 * Solo play draws regional market events in the browser (frontend/apps/ocean-lab/src/atlas/
 * regionalEvents.ts) on the public seed; both pin market-events-parity.json.
 */
final class RegionalEventsParityTest extends TestCase
{
    /** @return array{seed:int,from:int,to:int,regions:array<string,string>,events:list<array{string,int,int,int,int}>,lines:list<array{string,int,string,int,int,int,int,int}>,advances:list<array{string,int,string,int,int,int,int}>} */
    private static function fixture(): array
    {
        /** @var array{seed:int,from:int,to:int,regions:array<string,string>,events:list<array{string,int,int,int,int}>,lines:list<array{string,int,string,int,int,int,int,int}>,advances:list<array{string,int,string,int,int,int,int}>} */
        return json_decode((string) file_get_contents(\dirname(__DIR__, 4).'/shared/data/economy/market-events-parity.json'), true, 32, \JSON_THROW_ON_ERROR);
    }

    public function testTheScheduleLinesAndProjectionsMatchTheBrowser(): void
    {
        $rules = new MarketRules(\dirname(__DIR__, 4).'/shared/data');
        $fixture = self::fixture();
        foreach ($fixture['regions'] as $port => $region) {
            self::assertSame($region, $rules->events()->region($port), $port);
        }
        self::assertGreaterThan(20, \count($fixture['events']));
        self::assertSame(
            $fixture['events'],
            array_map(static fn (array $e): array => [$e['key'], $e['start'], $e['end'], $e['targetPercent'], $e['valuePercent']], $rules->events()->between($fixture['from'], $fixture['to'])),
        );
        self::assertGreaterThan(100, \count($fixture['lines']));
        foreach ($fixture['lines'] as [$port, $rank, $good, $tick, $target, $value, $flow, $swing]) {
            self::assertSame(['target' => $target, 'value' => $value, 'flow' => $flow, 'swing' => $swing], $rules->lines($port, $rank, $tick)[$good], $port.' '.$good.' '.$tick);
        }
        foreach ($fixture['advances'] as [$port, $rank, $good, $units, $from, $to, $result]) {
            self::assertSame($result, $rules->advance($port, $rank, $good, $units, $from, $to), $port.' '.$good.' '.$from.'..'.$to);
        }
    }
}
