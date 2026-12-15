<?php

declare(strict_types=1);

namespace App\Tests\Unit\Economy;

use App\Economy\Effects;
use App\Economy\GuideCounters;
use App\Economy\ItemGrant;
use App\Economy\LedgerLine;
use App\Tests\Captains;
use PHPUnit\Framework\TestCase;

final class EffectsTest extends TestCase
{
    public function testAppliesEveryChangeAndBumpsTheRevisionOnce(): void
    {
        $before = Captains::state(purseMinor: 30000, hold: ['olive-oil' => 10, 'salt' => 4], entrepot: ['wine' => 2], revision: 6);
        $effects = new Effects(
            purseDeltaMinor: -11_000,
            cargoDeltas: ['hold' => ['olive-oil' => 5, 'salt' => -4], 'entrepot' => ['wine' => -2, 'grain' => 3]],
            itemsAdded: [new ItemGrant('sweeps', 5500), new ItemGrant('lateen-coaster', 0)],
            activeHull: 'lateen-coaster',
            guide: new GuideCounters(5, 1, 200),
            guideEnabled: false,
            look: ['coat' => 'Ochre'] + Captains::LOOK,
            receipt: ['note' => 'test'],
            ledger: [
                LedgerLine::silver(-5500, 'yard:velastra'),
                LedgerLine::silver(-5500, 'market:velastra'),
                new LedgerLine('hold', 'olive-oil', 5, 'market:velastra'),
                new LedgerLine('hold', 'salt', -4, 'market:velastra'),
                new LedgerLine('entrepot', 'wine', -2, 'store:transfer'),
                new LedgerLine('entrepot', 'grain', 3, 'store:transfer'),
            ],
        );
        $after = $effects->applyTo($before);

        self::assertSame(7, $after->revision);
        self::assertSame(19_000, $after->purseMinor);
        self::assertSame(['olive-oil' => 15], $after->hold, 'Zero rows disappear.');
        self::assertSame(['grain' => 3], $after->entrepot);
        self::assertSame(['hero-merchant' => 0, 'lateen-coaster' => 0, 'sweeps' => 5500], $after->items);
        self::assertSame('lateen-coaster', $after->activeHull);
        self::assertSame([5, 1, 200], [$after->guideOilUnits, $after->guideStoredOilUnits, $after->guideProfitMinor]);
        self::assertFalse($after->guideEnabled);
        self::assertSame('Ochre', $after->look['coat']);
        self::assertSame(30000, $before->purseMinor, 'The input state is unchanged.');
    }

    public function testEmptyEffectsAreEmpty(): void
    {
        self::assertTrue((new Effects())->isEmpty());
        self::assertTrue((new Effects(cargoDeltas: ['hold' => ['salt' => 0]]))->isEmpty());
        self::assertFalse((new Effects(guideEnabled: true))->isEmpty());
    }

    public function testAnOutfitBeforeFirstTradeKeepsTheStarterGrantPending(): void
    {
        $fresh = Captains::state(items: [], revision: 0);
        $look = ['female' => true] + $fresh->look;
        $saved = (new Effects(look: $look))->applyTo($fresh);
        self::assertSame($look, $saved->look);
        self::assertSame(0, $saved->revision);
        self::assertSame([], $saved->items);
        self::assertSame($fresh->purseMinor, $saved->purseMinor);

        $this->expectException(\DomainException::class);
        (new Effects(look: $look, activeHull: 'three-mast-trader'))->applyTo($fresh);
    }

    public function testEveryPurseAndCargoChangeNeedsMatchingLedgerLines(): void
    {
        foreach ([
            'purse without ledger' => static fn () => new Effects(purseDeltaMinor: 5, receipt: []),
            'ledger sum differs' => static fn () => new Effects(purseDeltaMinor: 5, receipt: [], ledger: [LedgerLine::silver(4, 'grant:start')]),
            'cargo without ledger' => static fn () => new Effects(cargoDeltas: ['hold' => ['salt' => 1]], receipt: []),
            'ledger line on untouched asset' => static fn () => new Effects(receipt: [], ledger: [new LedgerLine('hold', 'salt', 1, 'market:velastra')]),
            'ledger without receipt' => static fn () => new Effects(purseDeltaMinor: 5, ledger: [LedgerLine::silver(5, 'grant:start')]),
            'item without receipt' => static fn () => new Effects(itemsAdded: [new ItemGrant('sweeps', 0)]),
            'unknown store' => static fn () => new Effects(cargoDeltas: ['deck' => ['salt' => 1]]),
            'silver in the hold' => static fn () => new LedgerLine('hold', 'silver', 1, 'x'),
            'zero line' => static fn () => LedgerLine::silver(0, 'x'),
        ] as $case => $make) {
            try {
                $make();
                self::fail('Accepted: '.$case);
            } catch (\InvalidArgumentException) {
                self::addToAssertionCount(1);
            }
        }
    }

    public function testBoundsAreEnforcedOnApply(): void
    {
        $state = Captains::state(purseMinor: 100, hold: ['salt' => 2]);
        foreach ([
            'overdraw' => new Effects(purseDeltaMinor: -101, receipt: [], ledger: [LedgerLine::silver(-101, 'market:velastra')]),
            'ceiling' => new Effects(purseDeltaMinor: Effects::MAX_BALANCE, receipt: [], ledger: [LedgerLine::silver(Effects::MAX_BALANCE, 'market:velastra')]),
            'negative cargo' => new Effects(cargoDeltas: ['hold' => ['salt' => -3]], receipt: [], ledger: [new LedgerLine('hold', 'salt', -3, 'market:velastra')]),
            'owned twice' => new Effects(itemsAdded: [new ItemGrant('hero-merchant', 0)], receipt: []),
            'unowned hull' => new Effects(activeHull: 'three-mast-trader'),
        ] as $case => $effects) {
            try {
                $effects->applyTo($state);
                self::fail('Applied: '.$case);
            } catch (\DomainException) {
                self::addToAssertionCount(1);
            }
        }
    }
}
