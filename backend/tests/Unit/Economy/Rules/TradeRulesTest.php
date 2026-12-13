<?php

declare(strict_types=1);

namespace App\Tests\Unit\Economy\Rules;

use App\Economy\Rules\Cargo;
use App\Economy\Rules\EconomyCatalogue;
use App\Economy\Rules\GuideCounters;
use App\Economy\Rules\Quote;
use App\Economy\Rules\Refusal;
use App\Economy\Rules\TradeRules;
use App\Economy\Rules\TradeSide;
use PHPUnit\Framework\Attributes\DataProvider;
use PHPUnit\Framework\TestCase;

final class TradeRulesTest extends TestCase
{
    private const MAX = EconomyCatalogue::MAX_MINOR;

    private static function rules(): TradeRules
    {
        return new TradeRules(RuleFixtures::catalogue());
    }

    public function testQuotePricesBothSidesInWholeMinorUnits(): void
    {
        self::assertEquals(new Quote(180, 1260), self::rules()->quote('velastra', TradeSide::Buy, 'olive-oil', 7));
        self::assertEquals(new Quote(265, 1855), self::rules()->quote('torre-grigia', TradeSide::Sell, 'olive-oil', 7));
        self::assertEquals(new Quote(400, 4_000_000), self::rules()->quote('torre-grigia', TradeSide::Buy, 'timber', 10000));
    }

    public function testQuoteRefusesWithoutAPrice(): void
    {
        foreach ([['genoa', 'grain'], ['velastra', 'pearls'], ['', '']] as [$settlement, $commodity]) {
            $quote = self::rules()->quote($settlement, TradeSide::Buy, $commodity, 1);
            self::assertInstanceOf(Refusal::class, $quote);
            self::assertSame(Refusal::NO_PRICE, $quote->code);
        }
    }

    /** @return iterable<string, array{int|float, bool}> */
    public static function quantities(): iterable
    {
        yield '0' => [0, false];
        yield '1' => [1, true];
        yield '10000' => [10000, true];
        yield '10001' => [10001, false];
        yield '-1' => [-1, false];
        yield '1.5' => [1.5, false];
        yield '5.0' => [5.0, false];
        yield 'NAN' => [\NAN, false];
        yield 'INF' => [\INF, false];
        yield 'PHP_INT_MAX' => [\PHP_INT_MAX, false];
        yield 'PHP_INT_MIN' => [\PHP_INT_MIN, false];
    }

    #[DataProvider('quantities')]
    public function testQuantityBounds(int|float $quantity, bool $valid): void
    {
        foreach (TradeSide::cases() as $side) {
            $quote = self::rules()->quote('velastra', $side, 'fresh-fish', $quantity);
            self::assertSame($valid, $quote instanceof Quote);
            if (!$valid) {
                self::assertInstanceOf(Refusal::class, $quote);
                self::assertSame(Refusal::INVALID_QUANTITY, $quote->code);
                RuleFixtures::assertRefused(Refusal::INVALID_QUANTITY, self::rules()->execute(RuleFixtures::state(hold: ['fresh-fish' => 4800]), $side, 'fresh-fish', $quantity));
            }
        }
    }

    public function testBuyMovesSilverToTheMarketAndCargoIntoTheHold(): void
    {
        $before = RuleFixtures::state();
        $outcome = RuleFixtures::outcome(self::rules()->execute($before, TradeSide::Buy, 'olive-oil', 7));

        self::assertSame(28740, $outcome->state->purseMinor);
        self::assertSame(['olive-oil' => 7], $outcome->state->hold);
        self::assertSame([
            'side' => 'buy',
            'settlementId' => 'velastra',
            'commodityId' => 'olive-oil',
            'quantity' => 7,
            'unitPriceMinor' => 180,
            'totalMinor' => 1260,
            'purseAfterMinor' => 28740,
            'heldAfter' => 7,
            'holdMassAfterKg' => 420,
        ], $outcome->receipt);
        self::assertSame([
            ['account' => 'purse', 'asset' => 'silver', 'delta' => -1260, 'counterparty' => 'market:velastra'],
            ['account' => 'hold', 'asset' => 'olive-oil', 'delta' => 7, 'counterparty' => 'market:velastra'],
        ], RuleFixtures::lines($outcome));
        RuleFixtures::assertConserved($before, $outcome);
        self::assertSame(30000, $before->purseMinor);
        self::assertSame([], $before->hold);
    }

    public function testSellMovesCargoToTheMarketAndSilverIntoThePurse(): void
    {
        $before = RuleFixtures::state(purse: 28740, hold: ['olive-oil' => 7, 'grain' => 1], berth: 'torre-grigia');
        $outcome = RuleFixtures::outcome(self::rules()->execute($before, TradeSide::Sell, 'olive-oil', 7));

        self::assertSame(30595, $outcome->state->purseMinor);
        self::assertSame(['grain' => 1], $outcome->state->hold);
        self::assertSame(0, $outcome->receipt['heldAfter']);
        self::assertSame(50, $outcome->receipt['holdMassAfterKg']);
        self::assertSame([
            ['account' => 'purse', 'asset' => 'silver', 'delta' => 1855, 'counterparty' => 'market:torre-grigia'],
            ['account' => 'hold', 'asset' => 'olive-oil', 'delta' => -7, 'counterparty' => 'market:torre-grigia'],
        ], RuleFixtures::lines($outcome));
        RuleFixtures::assertConserved($before, $outcome);
    }

    public function testPurseBoundaries(): void
    {
        $rules = self::rules();
        RuleFixtures::assertRefused(Refusal::INSUFFICIENT_FUNDS, $rules->execute(RuleFixtures::state(), TradeSide::Buy, 'timber', 79));
        self::assertSame(360, RuleFixtures::outcome($rules->execute(RuleFixtures::state(), TradeSide::Buy, 'timber', 78))->state->purseMinor);
        self::assertSame(0, RuleFixtures::outcome($rules->execute(RuleFixtures::state(purse: 1260), TradeSide::Buy, 'olive-oil', 7))->state->purseMinor);
        RuleFixtures::assertRefused(Refusal::INSUFFICIENT_FUNDS, $rules->execute(RuleFixtures::state(purse: 1259), TradeSide::Buy, 'olive-oil', 7));
        RuleFixtures::assertRefused(Refusal::INSUFFICIENT_FUNDS, $rules->execute(RuleFixtures::state(purse: 0), TradeSide::Buy, 'fresh-fish', 1));
    }

    public function testSaleStopsAtThePurseCeiling(): void
    {
        $rules = self::rules();
        $laden = static fn (int $purse) => RuleFixtures::state(purse: $purse, hold: ['olive-oil' => 7], berth: 'torre-grigia');

        $atCeiling = RuleFixtures::outcome($rules->execute($laden(self::MAX - 1855), TradeSide::Sell, 'olive-oil', 7));
        self::assertSame(self::MAX, $atCeiling->state->purseMinor);
        RuleFixtures::assertRefused(Refusal::PURSE_FULL, $rules->execute($laden(self::MAX - 1854), TradeSide::Sell, 'olive-oil', 7));
        RuleFixtures::assertRefused(Refusal::PURSE_FULL, $rules->execute($laden(self::MAX), TradeSide::Sell, 'olive-oil', 1));
        self::assertSame(self::MAX - 264, RuleFixtures::outcome($rules->execute($laden(self::MAX - 1854), TradeSide::Sell, 'olive-oil', 6))->state->purseMinor);
        self::assertSame(self::MAX - 300, RuleFixtures::outcome($rules->execute($laden(self::MAX), TradeSide::Buy, 'olive-oil', 1))->state->purseMinor);
    }

    public function testHoldCapacityComesFromTheActiveHull(): void
    {
        $rules = self::rules();
        $catalogue = RuleFixtures::catalogue();
        $rich = RuleFixtures::state(purse: 10_000_000, berth: 'torre-grigia');

        $full = RuleFixtures::outcome($rules->execute($rich, TradeSide::Buy, 'salt', 2400));
        self::assertSame(RuleFixtures::BRIG_KG, Cargo::massKg($catalogue, $full->state->hold));
        RuleFixtures::assertRefused(Refusal::HOLD_FULL, $rules->execute($full->state, TradeSide::Buy, 'fresh-fish', 1));
        RuleFixtures::assertRefused(Refusal::HOLD_FULL, $rules->execute($rich, TradeSide::Buy, 'salt', 2401));

        $coaster = RuleFixtures::state(purse: 100000, berth: 'torre-grigia', hull: 'lateen-coaster', owned: RuleFixtures::COASTER);
        $refused = $rules->execute($coaster, TradeSide::Buy, 'wine', 213);
        RuleFixtures::assertRefused(Refusal::HOLD_FULL, $refused);
        self::assertSame('The hold has room for 212 casks.', $refused instanceof Refusal ? $refused->message : '');
        self::assertSame(['wine' => 212], RuleFixtures::outcome($rules->execute($coaster, TradeSide::Buy, 'wine', 212))->state->hold);

        $unknownHull = RuleFixtures::state(hull: 'galleon');
        RuleFixtures::assertRefused(Refusal::HOLD_FULL, $rules->execute($unknownHull, TradeSide::Buy, 'grain', 1));
    }

    public function testRefusalsInTheOrderTheBrowserRulesCheck(): void
    {
        $rules = self::rules();
        RuleFixtures::assertRefused(Refusal::NOT_DOCKED, $rules->execute(RuleFixtures::state(berth: null), TradeSide::Buy, 'pearls', 0));
        RuleFixtures::assertRefused(Refusal::NOT_DOCKED, $rules->execute(RuleFixtures::state(berth: 'genoa'), TradeSide::Buy, 'grain', 1));
        RuleFixtures::assertRefused(Refusal::UNKNOWN_COMMODITY, $rules->execute(RuleFixtures::state(), TradeSide::Sell, 'pearls', 0));
        RuleFixtures::assertRefused(Refusal::UNKNOWN_COMMODITY, $rules->execute(RuleFixtures::state(), TradeSide::Buy, '../grain', 1));
        RuleFixtures::assertRefused(Refusal::NOT_ENOUGH_CARGO, $rules->execute(RuleFixtures::state(), TradeSide::Sell, 'wine', 1));
        RuleFixtures::assertRefused(Refusal::NOT_ENOUGH_CARGO, $rules->execute(RuleFixtures::state(hold: ['wine' => 5]), TradeSide::Sell, 'wine', 6));
        RuleFixtures::assertRefused(Refusal::INSUFFICIENT_FUNDS, $rules->execute(RuleFixtures::state(purse: 100, hold: ['salt' => 2400], berth: 'torre-grigia'), TradeSide::Buy, 'salt', 1));

        $short = $rules->execute(RuleFixtures::state(), TradeSide::Buy, 'timber', 79);
        self::assertSame('Not enough silver: 300.20 silver needed.', $short instanceof Refusal ? $short->message : '');
        $none = $rules->execute(RuleFixtures::state(), TradeSide::Sell, 'olive-oil', 1);
        self::assertSame('The hold carries 0 jars of olive oil.', $none instanceof Refusal ? $none->message : '');
    }

    public function testSamePortRoundTripNeverProfits(): void
    {
        $rules = self::rules();
        $catalogue = RuleFixtures::catalogue();
        foreach ($catalogue->settlementIds as $settlementId) {
            foreach ($catalogue->commodities as $commodity) {
                $start = RuleFixtures::state(purse: 10_000_000, berth: $settlementId);
                $bought = RuleFixtures::outcome($rules->execute($start, TradeSide::Buy, $commodity->id, 13));
                $sold = RuleFixtures::outcome($rules->execute($bought->state, TradeSide::Sell, $commodity->id, 13));
                RuleFixtures::assertConserved($start, $bought);
                RuleFixtures::assertConserved($bought->state, $sold);
                self::assertLessThan($start->purseMinor, $sold->state->purseMinor);
                self::assertSame([], $sold->state->hold);
            }
        }
    }

    public function testGuideRecordsTheMarginOfTheFirstDeliveryOnce(): void
    {
        $rules = self::rules();
        $bought = RuleFixtures::outcome($rules->execute(RuleFixtures::state(), TradeSide::Buy, 'olive-oil', 100))->state;
        self::assertSame(12000, $bought->purseMinor);
        self::assertEquals(new GuideCounters(100, 0, 0), $bought->guide);

        $laden = RuleFixtures::state(purse: 12000, hold: $bought->hold, berth: 'torre-grigia', guide: $bought->guide);
        $delivered = RuleFixtures::outcome($rules->execute($laden, TradeSide::Sell, 'olive-oil', 100))->state;
        self::assertSame(38500, $delivered->purseMinor);
        self::assertEquals(new GuideCounters(0, 8500, 0), $delivered->guide);

        $first = RuleFixtures::outcome($rules->execute($laden, TradeSide::Sell, 'olive-oil', 10))->state;
        self::assertEquals(new GuideCounters(0, 850, 0), $first->guide);
        $rest = RuleFixtures::outcome($rules->execute($first, TradeSide::Sell, 'olive-oil', 90))->state;
        self::assertSame(38500, $rest->purseMinor);
        self::assertEquals(new GuideCounters(0, 850, 0), $rest->guide);
    }

    public function testGuideCountsOnlyJarsBoughtAtTheOrigin(): void
    {
        $rules = self::rules();
        $elsewhere = RuleFixtures::outcome($rules->execute(RuleFixtures::state(berth: 'torre-grigia'), TradeSide::Buy, 'olive-oil', 5))->state;
        self::assertEquals(new GuideCounters(), $elsewhere->guide);

        $mixed = RuleFixtures::state(hold: ['olive-oil' => 50], berth: 'torre-grigia', guide: new GuideCounters(20, 0, 0));
        self::assertEquals(new GuideCounters(0, 1700, 0), RuleFixtures::outcome($rules->execute($mixed, TradeSide::Sell, 'olive-oil', 50))->state->guide);

        $back = RuleFixtures::state(hold: ['olive-oil' => 100], guide: new GuideCounters(100, 0, 7));
        self::assertEquals(new GuideCounters(70, 0, 7), RuleFixtures::outcome($rules->execute($back, TradeSide::Sell, 'olive-oil', 30))->state->guide);

        $stored = RuleFixtures::state(hold: ['olive-oil' => 36], entrepot: ['olive-oil' => 64], berth: 'torre-grigia', guide: new GuideCounters(36, 0, 64));
        self::assertEquals(new GuideCounters(0, 3060, 0), RuleFixtures::outcome($rules->execute($stored, TradeSide::Sell, 'olive-oil', 36))->state->guide);

        $done = RuleFixtures::state(guide: new GuideCounters(0, 850, 0));
        self::assertEquals(new GuideCounters(0, 850, 0), RuleFixtures::outcome($rules->execute($done, TradeSide::Buy, 'olive-oil', 5))->state->guide);
    }
}
