<?php

declare(strict_types=1);

namespace App\Tests\Unit\Market;

use App\Market\MapAverage;
use App\Market\MarketRules;
use PHPUnit\Framework\TestCase;

/**
 * The balanced map average (docs/economy.md#map-average-and-clues): a good that a few towns make
 * and many want must not read as the buyers' price.
 */
final class MapAverageTest extends TestCase
{
    public function testTwoMakersAreNotOutvotedByFiftyEightBuyers(): void
    {
        $average = new MapAverage();
        foreach ([1400, 1460] as $mid) {
            $average->add('mastic', MapAverage::CHEAP, ['mid' => $mid]);
        }
        for ($i = 0; $i < 58; ++$i) {
            $average->add('mastic', MapAverage::DEAR, ['mid' => 3190]);
        }
        self::assertSame(60, $average->ports('mastic'));
        // The plain mean over the 60 towns would be 3131: every buyer "near average".
        self::assertSame(intdiv(1430 + 3190, 2), $average->mean('mastic', 'mid'));
        self::assertSame(['mastic'], $average->goods());
        self::assertSame(0, $average->mean('glass', 'mid'));
        self::assertSame(0, $average->ports('glass'));
    }

    public function testGroupsAreAveragedExactlyAndRoundedHalfUp(): void
    {
        $average = new MapAverage();
        // Means 10/3, 7 and 5/2: their mean is 77/18 = 4.28; one group alone is the plain mean.
        foreach ([3, 3, 4] as $value) {
            $average->add('grain', MapAverage::CHEAP, ['buy' => $value, 'sell' => 1]);
        }
        $average->add('grain', MapAverage::PLAIN, ['buy' => 7, 'sell' => 1]);
        foreach ([2, 3] as $value) {
            $average->add('grain', MapAverage::DEAR, ['buy' => $value, 'sell' => 2]);
        }
        self::assertSame(4, $average->mean('grain', 'buy'));
        // (1 + 1 + 2) / 3 = 1.33
        self::assertSame(1, $average->mean('grain', 'sell'));
        $average->add('salt', MapAverage::PLAIN, ['buy' => 2]);
        $average->add('salt', MapAverage::PLAIN, ['buy' => 3]);
        self::assertSame(3, $average->mean('salt', 'buy'), '2.5 rounds up');
    }

    public function testEveryRegionalGoodIsDearWhereWantedAndCheapWhereMade(): void
    {
        $dir = \dirname(__DIR__, 4).'/shared/data';
        $rules = new MarketRules($dir, null, false);
        $average = new MapAverage();
        $lines = [];
        foreach (json_decode((string) file_get_contents($dir.'/world/mediterranean/atlas.json'), true, 32, \JSON_THROW_ON_ERROR)['towns'] as $town) {
            foreach ($rules->calmLines($town['id'], $town['rank']) as $good => $line) {
                $side = $rules->side($town['id'], $good);
                $average->add($good, $side, ['mid' => $rules->mid($line, $line['target'])]);
                $lines[] = [$town['id'], $good, $side, $rules->unit($line, $line['target'], true), $rules->unit($line, $line['target'], false)];
            }
        }
        // At rest, what a town wants or imports sells there above the map average, and what it
        // makes or exports is bought there below it. Under the plain mean over towns, most wanted
        // speciality lines paid less than the "average".
        $checked = [MapAverage::CHEAP => 0, MapAverage::DEAR => 0];
        foreach ($lines as [$port, $good, $side, $buy, $sell]) {
            $mean = $average->mean($good, 'mid');
            if (MapAverage::DEAR === $side) {
                self::assertGreaterThan($mean, $sell, $port.' wants '.$good);
                ++$checked[$side];
            } elseif (MapAverage::CHEAP === $side) {
                self::assertLessThan($mean, $buy, $port.' makes '.$good);
                ++$checked[$side];
            }
        }
        self::assertGreaterThan(2500, $checked[MapAverage::DEAR]);
        self::assertGreaterThan(1200, $checked[MapAverage::CHEAP]);
    }
}
