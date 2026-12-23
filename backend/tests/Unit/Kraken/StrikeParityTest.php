<?php

declare(strict_types=1);

namespace App\Tests\Unit\Kraken;

use App\Kraken\Attack;
use App\Kraken\Schedule;
use App\Movement\Pose;
use PHPUnit\Framework\TestCase;

/**
 * The game draws each blow at the point it works out from the same breach
 * (frontend/apps/ocean-lab/src/atlas/kraken/battle.ts, strikePoint). Both pin
 * this fixture. UPDATE_PARITY=1 rewrites it after a deliberate rule change.
 */
final class StrikeParityTest extends TestCase
{
    private const FILE = __DIR__.'/../../../../shared/data/pve/kraken-strike-parity.json';

    public function testEveryBreachStrikesTheSameWaterInTheGame(): void
    {
        $rules = new Schedule(\dirname(__DIR__, 4).'/shared/data');
        $window = $rules->window(62345);
        $window['x'] = $window['z'] = 0;
        $passes = [];
        foreach ([0, 1.1, 2.6, -2.2] as $i => $heading) {
            foreach ([1, 2, 3] as $kind) {
                $wave = 3 * $i + $kind;
                $ship = new Pose(40.0 * $i - 60, 25.0 * $kind, $heading, 0);
                $attack = Attack::breach($rules, $window, $wave, $ship, 0, $rules->fight['strength']);
                self::assertTrue($attack->threatened($ship));
                $passes[] = [
                    'kind' => $attack->kind,
                    'ship' => ['x' => $ship->x, 'z' => $ship->z],
                    'x' => round($attack->x, 4),
                    'z' => round($attack->z, 4),
                    'bearing' => round($attack->bearing, 6),
                    'targetX' => round($attack->targetX, 4),
                    'targetZ' => round($attack->targetZ, 4),
                    'radiusM' => $attack->radiusM,
                    'damage' => $attack->damage,
                    'warnMs' => $attack->warnMs,
                    'impactMs' => $attack->impactMs,
                    'pace' => round($attack->pace, 6),
                ];
            }
        }
        if (getenv('UPDATE_PARITY')) {
            file_put_contents(self::FILE, json_encode(['passes' => $passes], \JSON_PRETTY_PRINT | \JSON_THROW_ON_ERROR)."\n");
        }
        $fixture = json_decode((string) file_get_contents(self::FILE), true, 16, \JSON_THROW_ON_ERROR);
        self::assertEqualsWithDelta($fixture, ['passes' => $passes], 0.0002);
    }
}
