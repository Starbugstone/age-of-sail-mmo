<?php

declare(strict_types=1);

namespace App\Tests\Unit\Movement;

use App\Movement\OfflineSafety;
use PHPUnit\Framework\TestCase;

final class OfflineSafetyTest extends TestCase
{
    public function testRefusalBoundaries(): void
    {
        $safety = new OfflineSafety(__DIR__.'/../../../../shared/data');
        $ship = ['armed' => true, 'faction' => 'Pirates'];
        foreach ([[800, 'offline_encounter'], [800.01, 'offline_pursued'], [1500, 'offline_pursued'], [1500.01, 'offline_hostile'], [3000, 'offline_hostile'], [3000.01, null]] as [$range, $expected]) {
            $fleet = [['range' => $range, 'ship' => $ship]];
            self::assertSame($expected, $safety->refusal($fleet, 0, null, 0));
            self::assertNull($safety->refusal($fleet, -1, null, 0));
        }
        self::assertSame('offline_cooldown', $safety->refusal([], 0, 1000, 120999));
        self::assertNull($safety->refusal([], 0, 1000, 121000));
        self::assertFalse(OfflineSafety::isProtectedOfflineVoyage(100, 99, 'sailing'));
        self::assertTrue(OfflineSafety::isProtectedOfflineVoyage(100, 100, 'sailing'));
        self::assertFalse(OfflineSafety::isProtectedOfflineVoyage(100, 100, 'arrived'));
    }
}
