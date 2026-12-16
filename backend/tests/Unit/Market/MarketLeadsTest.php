<?php

declare(strict_types=1);

namespace App\Tests\Unit\Market;

use App\Market\MarketLeads;
use App\Market\MarketRules;
use PHPUnit\Framework\Attributes\DataProvider;
use PHPUnit\Framework\TestCase;

/**
 * The browser ranks solo trade leads with leads.ts and the server with MarketLeads. Both pin the
 * same vectors (shared/data/economy/leads-parity.json, written by leads.test.ts).
 *
 * @phpstan-import-type Origin from MarketLeads
 * @phpstan-import-type Candidate from MarketLeads
 * @phpstan-import-type Buyer from MarketLeads
 * @phpstan-import-type Leads from MarketRules
 *
 * @phpstan-type ParityCase array{name:string,commodity:string,origin:Origin,candidates:list<Candidate>,buyers:list<Buyer>}
 */
final class MarketLeadsTest extends TestCase
{
    private static function dir(): string
    {
        return \dirname(__DIR__, 4).'/shared/data';
    }

    /** @return array{limits:Leads,cases:list<ParityCase>} */
    private static function fixture(): array
    {
        /** @var array{limits:Leads,cases:list<ParityCase>} */
        return json_decode((string) file_get_contents(self::dir().'/economy/leads-parity.json'), true, 32, \JSON_THROW_ON_ERROR);
    }

    /** @return iterable<string, array{ParityCase}> */
    public static function cases(): iterable
    {
        foreach (self::fixture()['cases'] as $case) {
            yield $case['name'] => [$case];
        }
    }

    /** @param ParityCase $case */
    #[DataProvider('cases')]
    public function testBuyersMatchTheBrowser(array $case): void
    {
        $leads = new MarketLeads(new MarketRules(self::dir()), self::fixture()['limits']);
        self::assertSame($case['buyers'], $leads->bestBuyers($case['origin'], $case['candidates']));
    }

    public function testTheVectorsUseTheTuningDefaults(): void
    {
        self::assertSame(self::fixture()['limits'], (new MarketRules(self::dir()))->leads());
        self::assertCount(5, self::fixture()['cases']);
    }

    public function testLadderUnitsAndProceeds(): void
    {
        self::assertSame([1, 2, 5, 10, 20, 44], MarketLeads::ladderUnits(44, 44));
        self::assertSame([1, 2, 5, 10, 20, 36, 50, 60], MarketLeads::ladderUnits(60, 36));
        self::assertSame([1], MarketLeads::ladderUnits(1, 1));
        self::assertSame([], MarketLeads::ladderUnits(0, 0));
        $ladder = [[1, 300], [2, 599], [5, 1499], [10, 2995]];
        self::assertSame(0, MarketLeads::ladderProceeds($ladder, 0));
        self::assertSame(599, MarketLeads::ladderProceeds($ladder, 2));
        // Between rungs: a straight line, rounded down, never above the real curve.
        self::assertSame(599 + intdiv((1499 - 599) * 1, 3), MarketLeads::ladderProceeds($ladder, 3));
        self::assertSame(2995, MarketLeads::ladderProceeds($ladder, 99), 'Flat past the last rung.');
        self::assertSame(0, MarketLeads::ladderProceeds([], 5));
    }

    public function testAHeldStackIsWeighedByItsExactAverageCost(): void
    {
        // 3849 soldi for 23: the cent shares step 167, 168, 167… and once stopped the search at 2 units.
        // Same case and numbers as leads.test.ts (HELD_ROUNDING).
        $leads = new MarketLeads(new MarketRules(self::dir()));
        $line = ['target' => 624, 'value' => 177, 'flow' => 10, 'swing' => 18];
        $b = $leads->evaluate(['kind' => 'held', 'units' => 23, 'cost' => 3849], ['port' => 'gn-1', 'km' => 10, 'listing' => ['line' => $line, 'stock' => 606]]);
        self::assertNotNull($b);
        self::assertSame([21, 24], [$b['units'], $b['profit']]);
    }

    public function testNothingPaysWhenTheBuyerHasNoRoomOrNoMargin(): void
    {
        $rules = new MarketRules(self::dir());
        $leads = new MarketLeads($rules);
        $line = ['target' => 100, 'value' => 100, 'flow' => 10, 'swing' => 18];
        $here = ['kind' => 'buy', 'listing' => ['line' => $line, 'stock' => 100], 'cap' => 50];
        self::assertNull($leads->evaluate($here, ['port' => 'gn-1', 'km' => 10, 'listing' => ['line' => $line, 'stock' => 200]]), 'Full stalls take nothing.');
        self::assertSame([], $leads->bestBuyers($here, [['port' => 'gn-1', 'km' => 10, 'listing' => ['line' => $line, 'stock' => 100]]]), 'The same price loses the spread.');
        self::assertSame([], $leads->bestBuyers($here, [['port' => 'gn-1', 'km' => 1501, 'listing' => ['line' => [...$line, 'value' => 900], 'stock' => 100]]]), 'Out of range.');
        self::assertSame(0, $leads->affordable($line, 100, 0, 50));
        self::assertSame(50, $leads->affordable($line, 100, 10 ** 9, 50));
        self::assertSame(100, $leads->affordable($line, 100, 10 ** 9, 500), 'At most the stock.');
    }
}
