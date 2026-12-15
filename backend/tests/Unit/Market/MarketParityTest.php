<?php

declare(strict_types=1);

namespace App\Tests\Unit\Market;

use App\Market\CostBasis;
use App\Market\MarketRules;
use PHPUnit\Framework\TestCase;

/**
 * The browser prices solo markets and quotes online orders with its own copy of the rules
 * (frontend/apps/ocean-lab/src/atlas/markets.ts). Both pin the same fixture.
 */
final class MarketParityTest extends TestCase
{
    private static function dir(): string
    {
        return \dirname(__DIR__, 4).'/shared/data';
    }

    /** @return array<string, mixed> */
    private static function fixture(): array
    {
        /** @var array<string, mixed> */
        return json_decode((string) file_get_contents(self::dir().'/economy/market-parity.json'), true, 32, \JSON_THROW_ON_ERROR);
    }

    public function testListedLinesMatchTheBrowser(): void
    {
        $rules = new MarketRules(self::dir());
        $ranks = [];
        foreach (json_decode((string) file_get_contents(self::dir().'/world/mediterranean/atlas.json'), true, 32, \JSON_THROW_ON_ERROR)['towns'] as $town) {
            $ranks[$town['id']] = $town['rank'];
        }
        /** @var array<string, array<string, mixed>> $lines */
        $lines = self::fixture()['lines'];
        foreach ($lines as $port => $expected) {
            self::assertSame($expected, $rules->calmLines($port, $ranks[$port]), $port);
        }
    }

    public function testCostBasisMatchesTheBrowser(): void
    {
        /** @var list<array{cost: int|null, held: int, delta: int, paid: int|null, after: int|null, share: int|null}> $vectors */
        $vectors = self::fixture()['costs'];
        foreach ($vectors as $v) {
            self::assertSame($v['after'], CostBasis::after($v['cost'], $v['held'], $v['delta'], $v['paid']), json_encode($v, \JSON_THROW_ON_ERROR));
            if ($v['delta'] < 0) {
                self::assertSame($v['share'], CostBasis::share($v['cost'], $v['held'], -$v['delta']));
            }
        }
    }

    public function testOrderQuotesMatchTheBrowser(): void
    {
        $rules = new MarketRules(self::dir());
        $fixture = self::fixture();
        /** @var list<array{target:int,value:int,flow:int,swing:int}> $lines */
        $lines = $fixture['quoteLines'];
        /** @var list<array{0:int,1:int,2:int,3:string,4:int,5:int|null}> $vectors */
        $vectors = $fixture['quotes'];
        self::assertGreaterThan(400, \count($vectors));
        foreach ($vectors as [$line, $stock, $lots, $side, $units, $total]) {
            self::assertSame($total, $rules->quote($lines[$line], $stock, 'buy' === $side, $units, $lots), json_encode([$line, $stock, $lots, $side, $units], \JSON_THROW_ON_ERROR));
        }
    }

    public function testEveryAtlasTownHasGoodsAndEveryGoodIsKnown(): void
    {
        $rules = new MarketRules(self::dir());
        foreach (json_decode((string) file_get_contents(self::dir().'/world/mediterranean/atlas.json'), true, 32, \JSON_THROW_ON_ERROR)['towns'] as $town) {
            $trade = $rules->trade($town['id']);
            foreach ([...$trade['staples'], ...$trade['makes'], ...$trade['wants']] as $id) {
                self::assertTrue($rules->known($id), $id);
            }
            self::assertSame([], array_intersect($trade['makes'], $trade['wants']));
        }
        self::assertFalse($rules->known('opium'));
        self::assertSame('Chios mastic', $rules->name('mastic'));
    }
}
