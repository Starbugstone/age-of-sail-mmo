<?php

declare(strict_types=1);

namespace App\Tests\Unit\Shipyard;

use App\Market\MarketRefusal;
use App\Market\OrderRequest;
use App\Movement\MovementData;
use App\Movement\Sailing;
use App\Shipyard\Refits;
use App\Tests\Captains;
use PHPUnit\Framework\TestCase;

final class RefitsTest extends TestCase
{
    public function testFullBrigBatteryUsesCrewAndCargoAndLowersTopSpeed(): void
    {
        $yard = new Refits(Captains::catalog());
        $data = new MovementData(\dirname(__DIR__, 4).'/shared/data');
        $captain = Captains::state(30000);
        foreach (['gun-4-1' => 6400, 'gun-6-2' => 9600, 'gun-4-3' => 6400] as $item => $price) {
            $captain = $yard->purchase($captain, 'gn-3164603', $item, $price)->applyTo($captain);
        }
        self::assertSame(5040, $yard->mass($captain));
        self::assertSame(3, Refits::gunPairs(Refits::of($captain)));
        $hull = $data->hull($captain->activeHull);
        self::assertNotNull($hull);
        $speed = Sailing::passageTarget($hull, $data->voyage(), $yard->mass($captain) / $hull->cargoCapacityKg, 10, 'breeze', 'full', 0.65);
        self::assertEqualsWithDelta(6.356480849, $speed, 1e-8);
        self::assertLessThan(Sailing::passageTarget($hull, $data->voyage(), 0, 10, 'breeze', 'full', 0.65), $speed);
        $this->expectException(MarketRefusal::class);
        $this->expectExceptionMessage('station');
        $yard->purchase($captain, 'gn-3164603', 'gun-4-4', 6400);
    }

    public function testAShipLoadedBeyondHerRoomSailsAsAFullOne(): void
    {
        $yard = new Refits(Captains::catalog());
        $captain = Captains::state(0);
        self::assertSame([500, 0], $yard->loadout($captain, 60_000, 120_000));
        self::assertSame([1000, 0], $yard->loadout($captain, 122_000, 120_000));
    }

    public function testOneDebitPerFittingAndIndependentEffectsOnTheBrig(): void
    {
        $yard = new Refits(Captains::catalog());
        $data = new MovementData(\dirname(__DIR__, 4).'/shared/data');
        $before = Captains::state(14000, ['grain' => 3], ['wine' => 2]);
        $sweeps = $yard->purchase($before, 'gn-3164603', 'sweeps', 5500);
        $after = $sweeps->applyTo($before);
        self::assertSame(8500, $after->purseMinor);
        self::assertSame(['sweeps'], Refits::names(Refits::of($after)));
        self::assertCount(1, $sweeps->ledger);
        self::assertSame(-5500, $sweeps->ledger[0]->delta);
        self::assertSame('shipyard:gn-3164603', $sweeps->ledger[0]->counterparty);
        $both = $yard->purchase($after, 'gn-3181402', 'canvas', 8500)->applyTo($after);
        self::assertSame(0, $both->purseMinor);
        self::assertSame($before->hold, $both->hold);
        self::assertSame($before->entrepot, $both->entrepot);
        self::assertSame(['sweeps', 'canvas'], Refits::names(Refits::of($both)));
        $fitted = $data->hull($before->activeHull, Refits::of($both));
        $stock = $data->hull($before->activeHull);
        self::assertNotNull($fitted);
        self::assertNotNull($stock);
        self::assertEqualsWithDelta(1.44, Sailing::rowingTarget($fitted, 0), 1e-8);
        self::assertEqualsWithDelta(3.74, Sailing::responseTimeSec($fitted, $data->voyage(), 1, 'full', false), 1e-8);
        self::assertEqualsWithDelta(1.2 * Sailing::rowingTarget($stock, 0.6), Sailing::rowingTarget($fitted, 0.6), 1e-8);
        self::assertSame($stock->maxSpeedMs, $fitted->maxSpeedMs);
        self::assertSame($stock->coastTimeSec, $fitted->coastTimeSec);
        self::assertSame(4.4, $stock->accelTimeSec);
    }

    public function testRefusesUnknownGearDuplicateAndWrongOrUnaffordablePrice(): void
    {
        $yard = new Refits(Captains::catalog());
        $state = Captains::state(8499, items: ['hero-merchant' => 0, 'sweeps' => 5500]);
        foreach ([
            ['sweeps', 5500, 'already_fitted'],
            ['canvas', 8500, 'insufficient_balance'],
            ['canvas', 8499, 'price_changed'],
            ['arms', 6500, 'unknown_refit'],
            ['hero-merchant', 0, 'unknown_refit'],
        ] as [$id, $total, $reason]) {
            try {
                $yard->purchase($state, 'gn-3164603', $id, $total);
                self::fail('Accepted '.$id);
            } catch (MarketRefusal $e) {
                self::assertSame($reason, $e->reason);
            }
        }
    }

    public function testOnlySingleWholeOrdersForSupportedRefits(): void
    {
        $args = ['commodity' => 'sweeps', 'units' => 1, 'total' => 5500, 'epoch' => 1, 'side' => 'refit'];
        // The keys the request body carried: a refit sends the commandId and an exact total.
        $keys = ['commandId', ...array_keys($args)];
        self::assertEquals($args, (new OrderRequest(...$args))->order($keys));
        self::assertNull((new OrderRequest(...$args))->order([...$keys, 'maxTotal']));
        foreach ([['units' => 2], ['units' => true], ['commodity' => 'cannons'], ['total' => '5500'], ['epoch' => 0]] as $bad) {
            self::assertNull((new OrderRequest(...[...$args, ...$bad]))->order($keys));
        }
    }

    public function testRepairsRequireTheWholeQuoteAndNeverTrustExtraFields(): void
    {
        $args = ['commodity' => 'hero-merchant', 'units' => 17, 'total' => 1700, 'epoch' => 1, 'side' => 'repair', 'hullBefore' => 76, 'conditionRevision' => 0];
        $request = new OrderRequest(...$args);
        $keys = ['commandId', ...array_keys($args)];
        self::assertEquals($args, $request->order($keys));
        foreach (array_keys($args) as $required) {
            self::assertNull($request->order(array_values(array_diff($keys, [$required]))));
        }
        self::assertNull($request->order([...$keys, 'hullAfter']));
        foreach ([['units' => 0], ['hullBefore' => 0], ['total' => 1700.0], ['conditionRevision' => 1.0], ['conditionRevision' => -1], ['conditionRevision' => 4_294_967_296]] as $bad) {
            self::assertNull((new OrderRequest(...[...$args, ...$bad]))->order($keys));
        }
    }
}
