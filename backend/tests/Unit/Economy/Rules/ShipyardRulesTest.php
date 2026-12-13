<?php

declare(strict_types=1);

namespace App\Tests\Unit\Economy\Rules;

use App\Economy\Rules\Refusal;
use App\Economy\Rules\ShipyardRules;
use PHPUnit\Framework\TestCase;

final class ShipyardRulesTest extends TestCase
{
    private static function rules(): ShipyardRules
    {
        return new ShipyardRules(RuleFixtures::catalogue());
    }

    public function testBuysAHullAndSwitchesBackForFree(): void
    {
        $rich = RuleFixtures::state(purse: 100000, hold: ['fresh-fish' => 680]);
        $bought = RuleFixtures::outcome(self::rules()->order($rich, 'lateen-coaster'));

        self::assertSame(65000, $bought->state->purseMinor);
        self::assertSame('lateen-coaster', $bought->state->activeHull);
        self::assertSame(RuleFixtures::COASTER, $bought->state->ownedItems);
        self::assertSame([
            'itemId' => 'lateen-coaster',
            'kind' => 'hull',
            'settlementId' => 'velastra',
            'purchased' => true,
            'pricePaidMinor' => 35000,
            'purseAfterMinor' => 65000,
            'activeHull' => 'lateen-coaster',
        ], $bought->receipt);
        self::assertSame([['account' => 'purse', 'asset' => 'silver', 'delta' => -35000, 'counterparty' => 'yard:velastra']], RuleFixtures::lines($bought));
        RuleFixtures::assertConserved($rich, $bought);

        $switched = RuleFixtures::outcome(self::rules()->order($bought->state, 'hero-merchant'));
        self::assertSame(65000, $switched->state->purseMinor);
        self::assertSame('hero-merchant', $switched->state->activeHull);
        self::assertSame(RuleFixtures::COASTER, $switched->state->ownedItems);
        self::assertFalse($switched->receipt['purchased']);
        self::assertSame(0, $switched->receipt['pricePaidMinor']);
        self::assertSame([], $switched->ledger);
        RuleFixtures::assertConserved($bought->state, $switched);
    }

    public function testASmallerHoldRefusesHeavierCargo(): void
    {
        $heavy = ['fresh-fish' => 681];
        RuleFixtures::assertRefused(Refusal::CARGO_TOO_HEAVY, self::rules()->order(RuleFixtures::state(purse: 100000, hold: $heavy), 'lateen-coaster'));
        RuleFixtures::assertRefused(Refusal::CARGO_TOO_HEAVY, self::rules()->order(RuleFixtures::state(purse: 0, hold: $heavy), 'lateen-coaster'));
        RuleFixtures::assertRefused(Refusal::CARGO_TOO_HEAVY, self::rules()->order(RuleFixtures::state(hold: $heavy, owned: RuleFixtures::COASTER), 'lateen-coaster'));
        self::assertSame('lateen-coaster', RuleFixtures::outcome(self::rules()->order(RuleFixtures::state(purse: 0, hold: ['fresh-fish' => 680], owned: RuleFixtures::COASTER), 'lateen-coaster'))->state->activeHull);
    }

    public function testOutfitsAreBoughtOnce(): void
    {
        $sweeps = RuleFixtures::outcome(self::rules()->order(RuleFixtures::state(), 'sweeps'));
        self::assertSame(24500, $sweeps->state->purseMinor);
        self::assertSame('hero-merchant', $sweeps->state->activeHull);
        self::assertSame('outfit', $sweeps->receipt['kind']);
        RuleFixtures::assertRefused(Refusal::ALREADY_EQUIPPED, self::rules()->order($sweeps->state, 'sweeps'));

        $canvas = RuleFixtures::outcome(self::rules()->order($sweeps->state, 'canvas'));
        self::assertSame(16000, $canvas->state->purseMinor);
        self::assertSame(['hero-merchant', 'sweeps', 'canvas'], $canvas->state->ownedItems);
        RuleFixtures::assertConserved($sweeps->state, $canvas);
    }

    public function testPurseBoundariesAndRefusals(): void
    {
        self::assertSame(0, RuleFixtures::outcome(self::rules()->order(RuleFixtures::state(purse: 5500), 'sweeps'))->state->purseMinor);
        RuleFixtures::assertRefused(Refusal::INSUFFICIENT_FUNDS, self::rules()->order(RuleFixtures::state(purse: 5499), 'sweeps'));
        RuleFixtures::assertRefused(Refusal::INSUFFICIENT_FUNDS, self::rules()->order(RuleFixtures::state(), 'three-mast-trader'));
        RuleFixtures::assertRefused(Refusal::ALREADY_EQUIPPED, self::rules()->order(RuleFixtures::state(), 'hero-merchant'));
        RuleFixtures::assertRefused(Refusal::NOT_DOCKED, self::rules()->order(RuleFixtures::state(berth: null), 'canvas'));
        RuleFixtures::assertRefused(Refusal::NOT_DOCKED, self::rules()->order(RuleFixtures::state(berth: 'genoa'), 'canvas'));
        foreach (['galleon', 'grain', '', 'hulls', '../canvas'] as $item) {
            RuleFixtures::assertRefused(Refusal::UNKNOWN_ITEM, self::rules()->order(RuleFixtures::state(), $item));
        }
    }
}
