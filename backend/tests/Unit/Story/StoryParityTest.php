<?php

declare(strict_types=1);

namespace App\Tests\Unit\Story;

use App\Log\LogRules;
use App\Market\MarketRefusal;
use App\Story\Situation;
use App\Story\StoryRules;
use App\Story\StoryState;
use App\Tests\Unit\Movement\MovementFixtures;
use App\World\WorldMap;
use PHPUnit\Framework\TestCase;
use Symfony\Component\Cache\Adapter\ArrayAdapter;

/**
 * Solo voyages tell the stories with their own copy of the rules
 * (frontend/apps/ocean-lab/src/atlas/story/storyRules.ts). Both pin the same careers.
 *
 * @phpstan-import-type Means from StoryRules
 */
final class StoryParityTest extends TestCase
{
    private static function rules(): StoryRules
    {
        $dir = MovementFixtures::sharedDataDir();
        $world = new WorldMap($dir, new ArrayAdapter());

        return new StoryRules($dir, $world, new LogRules($dir, $world));
    }

    /** @return array{means:Means,careers:list<array{seed:int,steps:list<array{at:array{x:float|int,z:float|int,headingRad:float|int,docked:?string,night:bool,now:int},encounter:?string,choice:?string,told:mixed,open:mixed,threads:list<string>}>,state:array{count:int,open:mixed,threads:list<mixed>,done:list<mixed>,seaAt:int,quayAt:int},standing:int,ornaments:list<string>}>,sights:list<array{id:string,coast:string,x:int,z:int}>} */
    private static function fixture(): array
    {
        return json_decode((string) file_get_contents(MovementFixtures::sharedDataDir().'/captain/stories/parity.json'), true, 32, \JSON_THROW_ON_ERROR);
    }

    public function testTheSameCareersAreTold(): void
    {
        $rules = self::rules();
        $fixture = self::fixture();
        $wet = static fn (int $x, int $z): bool => 0 !== abs($x + $z) % 3;
        foreach ($fixture['careers'] as $career) {
            $s = new StoryState();
            foreach ($career['steps'] as $i => $step) {
                $at = new Situation($step['at']['x'], $step['at']['z'], $step['at']['headingRad'], $step['at']['docked'], $step['at']['night'], $step['at']['now']);
                $rules->offer($s, $career['seed'], $at, $wet);
                $encounter = $rules->waiting($s, $at)[0] ?? null;
                self::assertSame($step['encounter'], $encounter, $career['seed'].' step '.$i);
                if (null !== $encounter) {
                    try {
                        $told = $rules->choose($s, $career['seed'], $at, $fixture['means'], $encounter, (string) $step['choice']);
                        unset($told['end']);
                    } catch (MarketRefusal $e) {
                        $told = $e->reason;
                    }
                    self::assertEquals($step['told'], $told, $career['seed'].' step '.$i);
                }
                self::assertEquals($step['open'], $s->open);
                self::assertSame($step['threads'], array_column($s->threads, 'id'));
            }
            self::assertEquals($career['state'], [...(array) $s, 'finds' => []]);
            self::assertSame($career['standing'], $rules->standing($s));
            $owned = array_keys($rules->ornaments($s));
            sort($owned);
            self::assertSame($career['ornaments'], $owned);
        }
    }

    public function testEverySightIsFoundFromItsOwnWater(): void
    {
        $rules = self::rules();
        $s = new StoryState();
        $coasts = [];
        foreach (self::fixture()['sights'] as ['id' => $id, 'coast' => $coast, 'x' => $x, 'z' => $z]) {
            $rules->find($s, new Situation($x, $z, 0, null, false, 1), $id);
            $coasts[$coast][] = $id;
        }
        self::assertCount(70, $s->finds);
        self::assertCount(11, $coasts);
        // The places of a coast are not all of it: its great ports count too.
        self::assertCount(\count($rules->ornaments(new StoryState())), $rules->ornaments($s));
    }

    public function testOnlyOwnedOrnamentsGoUp(): void
    {
        $rules = self::rules();
        $s = new StoryState();
        self::assertSame('', $rules->dress($s, []));
        self::assertSame('1.0.0.0.0.2', $rules->dress($s, ['figurehead' => 'figurehead-scroll', 'name' => 'name-halcyon']));
        foreach ([['emblem' => 'emblem-sun'], ['emblem' => 'trim-tar'], ['mast' => 'trim-tar'], ['trim' => 3], ['trim' => ['trim-tar']]] as $dress) {
            try {
                $rules->dress($s, $dress);
                self::fail(json_encode($dress, \JSON_THROW_ON_ERROR));
            } catch (MarketRefusal $e) {
                self::assertSame('ornament_unknown', $e->reason);
            }
        }
    }

    public function testTwoCaptainsCountChoicesOfOneMillisecondAlike(): void
    {
        $rules = self::rules();
        $one = new StoryState(done: [['fever-quay', 'land', 0, 3, 'gn-2467454']]);
        $other = new StoryState(done: [
            ['fever-quay', 'land', 0, 1, 'gn-2467454'],
            ['lamps-court', 'silent', 0, 2, 'gn-3164603'],
            ['house-again', 'list', 0, 3, 'gn-3164603'],
        ]);
        self::assertSame(14, $rules->standing($one, $other));
        self::assertSame(14, $rules->standing($other, $one));
    }
}
