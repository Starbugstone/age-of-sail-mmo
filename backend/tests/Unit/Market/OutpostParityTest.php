<?php

declare(strict_types=1);

namespace App\Tests\Unit\Market;

use App\Market\MarketRules;
use App\Market\OutpostRules;
use App\Movement\Pose;
use PHPUnit\Framework\TestCase;

/**
 * Solo voyages and the visit window price provisions with their own copy of the rules
 * (frontend/apps/ocean-lab/src/atlas/outposts.ts). Both pin the same fixture.
 */
final class OutpostParityTest extends TestCase
{
    private MarketRules $market;
    private OutpostRules $rules;

    protected function setUp(): void
    {
        $dir = self::dir();
        $this->market = new MarketRules($dir);
        $this->rules = new OutpostRules($dir, $this->market);
    }

    private static function dir(): string
    {
        return \dirname(__DIR__, 4).'/shared/data';
    }

    /** @return array<string,array{crew:string,people:int,closed:?string,reach:list<bool>,stores:list<array{good:string,line:array{target:int,value:int,flow:int,swing:int},lean:int,eaten:list<int>,quotes:list<?int>}>}> */
    private static function fixture(): array
    {
        /** @var array<string,array{crew:string,people:int,closed:?string,reach:list<bool>,stores:list<array{good:string,line:array{target:int,value:int,flow:int,swing:int},lean:int,eaten:list<int>,quotes:list<?int>}>}> */
        return json_decode((string) file_get_contents(self::dir().'/economy/outpost-parity.json'), true, 32, \JSON_THROW_ON_ERROR)['outposts'];
    }

    public function testTheSamePlacesTakeTheSameProvisionsAtTheSamePrices(): void
    {
        $fixture = self::fixture();
        self::assertSame(array_keys($fixture), array_keys($this->rules->all()));
        foreach ($fixture as $id => $expected) {
            $outpost = $this->rules->find($id) ?? self::fail($id);
            self::assertSame($expected['crew'], $outpost['crew'], $id);
            self::assertSame($expected['people'], $outpost['people'], $id);
            self::assertSame($expected['closed'], $this->rules->closed($id), $id);
            $lines = $this->rules->lines($outpost);
            self::assertSame(array_column($expected['stores'], 'good'), array_keys($lines), $id);
            foreach ($expected['stores'] as $store) {
                $line = $lines[$store['good']];
                $lean = $this->rules->lean($outpost, $store['good'], $line);
                $full = 2 * $line['target'];
                self::assertSame($store['line'], $line, $id);
                self::assertSame($store['lean'], $lean, $id);
                self::assertSame($store['eaten'], array_map(fn (int $ticks): int => $this->rules->eaten($line, $full, $lean, 988001, 988001 + $ticks), [13, 48, 200]), $id);
                $units = [1, intdiv($full - $lean + 1, 2), $full - $lean, $full - $lean + 1];
                self::assertSame($store['quotes'], array_map(fn (int $n): ?int => $this->market->quote($line, $lean, false, $n), $units), $id);
            }
            $at = $outpost['approach'];
            self::assertSame($expected['reach'], array_map(fn (int $east): bool => $this->rules->inReach($outpost, new Pose($at['x'] + $east, $at['z'], 0, 0)), [0, 400, 474, 476]), $id);
        }
    }

    public function testAnOutpostIdIsNeverAlsoAPort(): void
    {
        /** @var list<array{id:string}> $towns */
        $towns = json_decode((string) file_get_contents(self::dir().'/world/mediterranean/atlas.json'), true, 32, \JSON_THROW_ON_ERROR)['towns'];
        self::assertSame([], array_intersect(array_column($towns, 'id'), array_keys($this->rules->all())));
        foreach (array_keys($this->rules->all()) as $id) {
            self::assertMatchesRegularExpression('/^[a-z][a-z0-9-]{1,31}$/D', $id);
        }
    }
}
