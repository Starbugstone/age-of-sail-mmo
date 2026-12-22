<?php

declare(strict_types=1);

namespace App\Tests\Unit\Log;

use App\Log\LogRules;
use App\Log\LogState;
use App\Log\WildlifeSchedule;
use App\Tests\Unit\Movement\MovementFixtures;
use App\World\WorldMap;
use PHPUnit\Framework\TestCase;
use Symfony\Component\Cache\Adapter\ArrayAdapter;

/**
 * Solo voyages keep the log with their own copy of the rules
 * (frontend/apps/ocean-lab/src/atlas/captainLog/logRules.ts). Both pin the same fixtures.
 *
 * @phpstan-import-type Deed from LogRules
 */
final class LogParityTest extends TestCase
{
    /** @return array<string,mixed> */
    private static function fixture(string $name): array
    {
        return json_decode((string) file_get_contents(MovementFixtures::sharedDataDir().'/captain/'.$name), true, 32, \JSON_THROW_ON_ERROR);
    }

    public function testTheSameDeedsWriteTheSameLog(): void
    {
        /** @var array{steps:list<array{deed:Deed,at:int,fresh:list<string>}>,counters:array<string,int>,hailed:list<array{ship:int,at:int}>,measures:array<string,int>,renown:int} $fixture */
        $fixture = self::fixture('log-parity.json');
        $dir = MovementFixtures::sharedDataDir();
        $rules = new LogRules($dir, new WorldMap($dir, new ArrayAdapter()));
        $log = new LogState();
        foreach ($fixture['steps'] as $i => $step) {
            $fresh = $rules->record($log, $step['deed'], $step['at'], null);
            self::assertSame($step['fresh'], array_map(static fn (array $e): string => $e['kind'].':'.$e['id'], $fresh), $i.' '.$step['deed']['type']);
        }
        self::assertEquals($fixture['counters'], $log->counters);
        self::assertSame($fixture['hailed'], $log->hailed);
        foreach ($fixture['measures'] as $measure => $value) {
            self::assertSame($value, $rules->measured($log, $measure), $measure);
        }
        self::assertSame($fixture['renown'], $rules->renown($log));
    }

    public function testTheSameCreaturesAreInSight(): void
    {
        /** @var list<array{x:int,z:int,ms:int,sea:string,hour:float,seen:list<string>}> $looks */
        $looks = self::fixture('log-sightings-parity.json')['looks'];
        $dir = MovementFixtures::sharedDataDir();
        $rules = new LogRules($dir, new WorldMap($dir, new ArrayAdapter()));
        $wildlife = new WildlifeSchedule($dir, MovementFixtures::data());
        foreach ($looks as $look) {
            $seen = $wildlife->near($look['x'], $look['z'], $look['ms'], $look['sea'], $look['hour'], $rules->sight['speciesM']);
            sort($seen);
            self::assertSame($look['seen'], $seen, json_encode($look, \JSON_THROW_ON_ERROR));
            self::assertSame([], $wildlife->near($look['x'], $look['z'], $look['ms'], 'storm', $look['hour'], $rules->sight['speciesM']));
        }
    }
}
