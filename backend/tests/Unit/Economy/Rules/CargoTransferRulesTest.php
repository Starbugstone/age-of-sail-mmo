<?php

declare(strict_types=1);

namespace App\Tests\Unit\Economy\Rules;

use App\Economy\Rules\Cargo;
use App\Economy\Rules\CargoTransferRules;
use App\Economy\Rules\GuideCounters;
use App\Economy\Rules\Refusal;
use App\Economy\Rules\TransferDirection;
use PHPUnit\Framework\Attributes\DataProvider;
use PHPUnit\Framework\TestCase;

final class CargoTransferRulesTest extends TestCase
{
    private static function rules(): CargoTransferRules
    {
        return new CargoTransferRules(RuleFixtures::catalogue());
    }

    public function testDepositAndWithdrawMoveCargoWithoutSilver(): void
    {
        $before = RuleFixtures::state(hold: ['grain' => 5, 'wine' => 2], entrepot: ['grain' => 1]);
        $deposit = RuleFixtures::outcome(self::rules()->transfer($before, TransferDirection::Deposit, 'grain', 5));

        self::assertSame(['wine' => 2], $deposit->state->hold);
        self::assertSame(['grain' => 6], $deposit->state->entrepot);
        self::assertSame(30000, $deposit->state->purseMinor);
        self::assertSame([
            'direction' => 'deposit',
            'settlementId' => 'velastra',
            'commodityId' => 'grain',
            'quantity' => 5,
            'heldAfter' => 0,
            'storedAfter' => 6,
            'holdMassAfterKg' => 160,
        ], $deposit->receipt);
        self::assertSame([
            ['account' => 'hold', 'asset' => 'grain', 'delta' => -5, 'counterparty' => 'store:transfer'],
            ['account' => 'entrepot', 'asset' => 'grain', 'delta' => 5, 'counterparty' => 'store:transfer'],
        ], RuleFixtures::lines($deposit));
        RuleFixtures::assertConserved($before, $deposit);
        self::assertSame(0, array_sum(array_column(RuleFixtures::lines($deposit), 'delta')));

        $withdraw = RuleFixtures::outcome(self::rules()->transfer($deposit->state, TransferDirection::Withdraw, 'grain', 6));
        self::assertSame(['wine' => 2, 'grain' => 6], $withdraw->state->hold);
        self::assertSame([], $withdraw->state->entrepot);
        self::assertSame([
            ['account' => 'hold', 'asset' => 'grain', 'delta' => 6, 'counterparty' => 'store:transfer'],
            ['account' => 'entrepot', 'asset' => 'grain', 'delta' => -6, 'counterparty' => 'store:transfer'],
        ], RuleFixtures::lines($withdraw));
        RuleFixtures::assertConserved($deposit->state, $withdraw);
    }

    public function testEntrepotSlotsAndPartialStacks(): void
    {
        $catalogue = RuleFixtures::catalogue();
        $wine = $catalogue->commodity('wine');
        $grain = $catalogue->commodity('grain');
        self::assertNotNull($wine);
        self::assertNotNull($grain);
        self::assertSame(18 * 32, Cargo::storeSpaceUnits($catalogue, [], $wine));
        self::assertSame(18, Cargo::occupiedSlots($catalogue, ['wine' => 575]));
        self::assertSame(1, Cargo::storeSpaceUnits($catalogue, ['wine' => 575], $wine));
        self::assertSame(0, Cargo::storeSpaceUnits($catalogue, ['wine' => 575], $grain));
        self::assertSame(64, Cargo::storeSpaceUnits($catalogue, ['wine' => 544], $grain));

        $store = RuleFixtures::state(hold: ['wine' => 5, 'grain' => 5], entrepot: ['wine' => 575]);
        self::assertSame(['wine' => 576], RuleFixtures::outcome(self::rules()->transfer($store, TransferDirection::Deposit, 'wine', 1))->state->entrepot);
        RuleFixtures::assertRefused(Refusal::ENTREPOT_FULL, self::rules()->transfer($store, TransferDirection::Deposit, 'wine', 2));
        RuleFixtures::assertRefused(Refusal::ENTREPOT_FULL, self::rules()->transfer($store, TransferDirection::Deposit, 'grain', 1));
    }

    public function testWithdrawStopsAtTheHullCapacity(): void
    {
        $coaster = static fn (array $hold) => RuleFixtures::state(hold: $hold, entrepot: ['olive-oil' => 64], hull: 'lateen-coaster', owned: RuleFixtures::COASTER);

        $exact = RuleFixtures::outcome(self::rules()->transfer($coaster(['grain' => 260, 'wine' => 2]), TransferDirection::Withdraw, 'olive-oil', 64));
        self::assertSame(17000, $exact->receipt['holdMassAfterKg']);
        $over = $coaster(['grain' => 260, 'wine' => 2, 'fresh-fish' => 1]);
        RuleFixtures::assertRefused(Refusal::HOLD_FULL, self::rules()->transfer($over, TransferDirection::Withdraw, 'olive-oil', 64));
        self::assertSame(1, RuleFixtures::outcome(self::rules()->transfer($over, TransferDirection::Withdraw, 'olive-oil', 63))->state->entrepot['olive-oil']);
    }

    /** @return iterable<string, array{int|float, string|null}> */
    public static function quantities(): iterable
    {
        yield '0' => [0, Refusal::INVALID_QUANTITY];
        yield '-1' => [-1, Refusal::INVALID_QUANTITY];
        yield '1.5' => [1.5, Refusal::INVALID_QUANTITY];
        yield '5.0' => [5.0, Refusal::INVALID_QUANTITY];
        yield 'NAN' => [\NAN, Refusal::INVALID_QUANTITY];
        yield '1' => [1, null];
        yield 'all 5' => [5, null];
        yield '6 of 5' => [6, Refusal::NOT_ENOUGH_CARGO];
        yield '10000' => [10000, Refusal::NOT_ENOUGH_CARGO];
        yield '10001' => [10001, Refusal::NOT_ENOUGH_CARGO];
        yield 'PHP_INT_MAX' => [\PHP_INT_MAX, Refusal::NOT_ENOUGH_CARGO];
    }

    #[DataProvider('quantities')]
    public function testQuantityBounds(int|float $quantity, ?string $code): void
    {
        foreach (TransferDirection::cases() as $direction) {
            $before = RuleFixtures::state(hold: ['grain' => 5], entrepot: ['grain' => 5]);
            $result = self::rules()->transfer($before, $direction, 'grain', $quantity);
            if (null === $code) {
                RuleFixtures::assertConserved($before, RuleFixtures::outcome($result));
            } else {
                RuleFixtures::assertRefused($code, $result);
            }
        }
    }

    public function testRefusesAwayFromABerthAndForUnknownCargo(): void
    {
        $laden = ['grain' => 5];
        RuleFixtures::assertRefused(Refusal::NOT_DOCKED, self::rules()->transfer(RuleFixtures::state(hold: $laden, berth: null), TransferDirection::Deposit, 'grain', 1));
        RuleFixtures::assertRefused(Refusal::NOT_DOCKED, self::rules()->transfer(RuleFixtures::state(hold: $laden, berth: 'genoa'), TransferDirection::Deposit, 'grain', 1));
        RuleFixtures::assertRefused(Refusal::UNKNOWN_COMMODITY, self::rules()->transfer(RuleFixtures::state(hold: ['pearls' => 5]), TransferDirection::Deposit, 'pearls', 1));
        RuleFixtures::assertRefused(Refusal::NOT_ENOUGH_CARGO, self::rules()->transfer(RuleFixtures::state(), TransferDirection::Withdraw, 'wine', 1));
    }

    public function testGuideJarsFollowTheCargo(): void
    {
        $bought = RuleFixtures::state(hold: ['olive-oil' => 100], guide: new GuideCounters(100, 0, 0));
        $stored = RuleFixtures::outcome(self::rules()->transfer($bought, TransferDirection::Deposit, 'olive-oil', 64))->state;
        self::assertEquals(new GuideCounters(36, 0, 64), $stored->guide);
        $back = RuleFixtures::outcome(self::rules()->transfer($stored, TransferDirection::Withdraw, 'olive-oil', 64))->state;
        self::assertEquals(new GuideCounters(100, 0, 0), $back->guide);

        $mixed = RuleFixtures::state(hold: ['olive-oil' => 10], guide: new GuideCounters(3, 0, 0));
        self::assertEquals(new GuideCounters(0, 0, 3), RuleFixtures::outcome(self::rules()->transfer($mixed, TransferDirection::Deposit, 'olive-oil', 10))->state->guide);
        $done = RuleFixtures::state(hold: ['olive-oil' => 10], guide: new GuideCounters(0, 850, 0));
        self::assertEquals(new GuideCounters(0, 850, 0), RuleFixtures::outcome(self::rules()->transfer($done, TransferDirection::Deposit, 'olive-oil', 10))->state->guide);
        $grain = RuleFixtures::state(hold: ['grain' => 10], guide: new GuideCounters(5, 0, 2));
        self::assertEquals(new GuideCounters(5, 0, 2), RuleFixtures::outcome(self::rules()->transfer($grain, TransferDirection::Deposit, 'grain', 10))->state->guide);
    }
}
