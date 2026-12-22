<?php

declare(strict_types=1);

namespace App\Tests\Unit\Movement;

use App\Faction\SignalRules;
use App\Movement\ChallengeWaters;
use App\Movement\MovementData;
use App\Movement\OfflineSafety;
use App\Movement\Pose;
use PHPUnit\Framework\TestCase;
use Symfony\Component\Cache\Adapter\ArrayAdapter;

final class OfflineSafetyTest extends TestCase
{
    public function testChallengeWaters(): void
    {
        $dir = __DIR__.'/../../../../shared/data';
        $waters = new ChallengeWaters($dir, new MovementData($dir), new ArrayAdapter());
        /** @var list<array{name:string,x:int,z:int,allows:bool}> $samples */
        $samples = json_decode((string) file_get_contents($dir.'/economy/challenge-waters.test.json'), true, flags: \JSON_THROW_ON_ERROR);
        foreach ($samples as $point) {
            self::assertSame($point['allows'], $waters->allows(new Pose($point['x'], $point['z'], 0, 0)), $point['name']);
        }
    }

    public function testRefusalBoundaries(): void
    {
        $dir = __DIR__.'/../../../../shared/data';
        $safety = new OfflineSafety($dir, new ChallengeWaters($dir, new MovementData($dir), new ArrayAdapter()), new SignalRules($dir));
        $pose = new Pose(110122, -209138, 0, 0);
        $ship = ['armed' => true, 'faction' => 'Pirates'];
        foreach ([[800, 'offline_encounter'], [800.01, 'offline_pursued'], [1500, 'offline_pursued'], [1500.01, 'offline_hostile'], [3000, 'offline_hostile'], [3000.01, null]] as [$range, $expected]) {
            $fleet = [['observer' => $pose, 'range' => $range, 'ship' => $ship]];
            self::assertSame($expected, $safety->refusal($fleet, 0, null, 0));
            self::assertSame($expected, $safety->refusal($fleet, -14, null, 0));
            self::assertNull($safety->refusal($fleet, -15, null, 0));
            $fleet[0]['observer'] = new Pose(-237640, 831415, 0, 0);
            self::assertNull($safety->refusal($fleet, 0, null, 0));
            self::assertSame('offline_cooldown', $safety->refusal($fleet, 0, 1000, 120999));
        }
        self::assertSame('offline_cooldown', $safety->refusal([], 0, 1000, 120999));
        self::assertNull($safety->refusal([], 0, 1000, 121000));
        self::assertFalse(OfflineSafety::isProtectedOfflineVoyage(100, 99, 'sailing'));
        self::assertTrue(OfflineSafety::isProtectedOfflineVoyage(100, 100, 'sailing'));
        self::assertFalse(OfflineSafety::isProtectedOfflineVoyage(100, 100, 'arrived'));
    }
}
