<?php

declare(strict_types=1);

namespace App\Tests\Unit\Economy\Rules;

use App\Economy\Rules\CargoTransferRules;
use App\Economy\Rules\GuideCounters;
use App\Economy\Rules\Outcome;
use App\Economy\Rules\Refusal;
use App\Economy\Rules\RuleState;
use App\Economy\Rules\ShipyardRules;
use App\Economy\Rules\TradeRules;
use App\Economy\Rules\TradeSide;
use App\Economy\Rules\TransferDirection;
use PHPUnit\Framework\Attributes\DataProvider;
use PHPUnit\Framework\TestCase;

/**
 * Replays shared/data/economy/{trade,transfer,shipyard}-parity.json, which Vitest replays through
 * the browser rules (frontend/packages/trade-lab/src/economyParity.test.ts).
 */
final class ParityTest extends TestCase
{
    private const FILES = ['trade', 'transfer', 'shipyard'];

    /** @return iterable<string, array{string, array<string, mixed>}> */
    public static function vectors(): iterable
    {
        foreach (self::FILES as $kind) {
            foreach (self::file($kind) as $vector) {
                self::assertIsArray($vector);
                self::assertIsString($vector['name'] ?? null);
                /** @var array<string, mixed> $vector */
                yield $kind.': '.$vector['name'] => [$kind, $vector];
            }
        }
    }

    /** @param array<string, mixed> $vector */
    #[DataProvider('vectors')]
    public function testVector(string $kind, array $vector): void
    {
        $before = self::state($vector['state'] ?? null);
        $command = $vector['command'] ?? null;
        $expect = $vector['expect'] ?? null;
        self::assertIsArray($command);
        self::assertIsArray($expect);

        $result = self::apply($kind, $before, $command);

        if (true !== $expect['ok']) {
            self::assertInstanceOf(Refusal::class, $result);
            self::assertSame($expect['code'], $result->code);
            self::assertSame($expect['message'], $result->message);

            return;
        }
        $outcome = RuleFixtures::outcome($result);
        self::assertEquals(self::state($expect['state'] ?? null)->toArray(), $outcome->state->toArray());
        self::assertSame($expect['state']['ownedItems'] ?? null, $outcome->state->ownedItems);
        foreach (\is_array($expect['receipt'] ?? null) ? $expect['receipt'] : [] as $field => $value) {
            self::assertSame($value, $outcome->receipt[$field] ?? null, \sprintf('receipt.%s', $field));
        }
        RuleFixtures::assertConserved($before, $outcome);
    }

    public function testVectorFilesCoverEveryRuleRefusal(): void
    {
        $codes = [];
        $count = 0;
        foreach (self::FILES as $kind) {
            foreach (self::file($kind) as $vector) {
                ++$count;
                if (\is_array($vector) && \is_array($vector['expect'] ?? null) && \is_string($vector['expect']['code'] ?? null)) {
                    $codes[$vector['expect']['code']] = true;
                }
            }
        }
        $all = (new \ReflectionClass(Refusal::class))->getConstants();
        // execute() answers unknown_commodity before a price is looked up; TradeRulesTest covers quote().
        unset($all['NO_PRICE']);
        $all = array_values($all);
        $seen = array_keys($codes);
        sort($all);
        sort($seen);
        self::assertSame($all, $seen);
        self::assertGreaterThanOrEqual(90, $count);
    }

    /** @param array<array-key, mixed> $command */
    private static function apply(string $kind, RuleState $state, array $command): Outcome|Refusal
    {
        $catalogue = RuleFixtures::catalogue();
        $id = $command['commodityId'] ?? $command['itemId'] ?? null;
        self::assertIsString($id);
        if ('shipyard' === $kind) {
            return (new ShipyardRules($catalogue))->order($state, $id);
        }
        $quantity = $command['quantity'] ?? null;
        self::assertTrue(\is_int($quantity) || \is_float($quantity));
        if ('trade' === $kind) {
            self::assertIsString($command['side'] ?? null);

            return (new TradeRules($catalogue))->execute($state, TradeSide::from($command['side']), $id, $quantity);
        }
        self::assertIsString($command['direction'] ?? null);

        return (new CargoTransferRules($catalogue))->transfer($state, TransferDirection::from($command['direction']), $id, $quantity);
    }

    private static function state(mixed $raw): RuleState
    {
        self::assertIsArray($raw);
        $guide = $raw['guide'] ?? null;
        self::assertIsArray($guide);
        self::assertIsInt($raw['purseMinor'] ?? null);
        self::assertIsString($raw['activeHull'] ?? null);
        self::assertIsInt($guide['oilUnits'] ?? null);
        self::assertIsInt($guide['profitMinor'] ?? null);
        self::assertIsInt($guide['storedOilUnits'] ?? null);
        $berth = $raw['berth'] ?? null;
        self::assertTrue(null === $berth || \is_string($berth));
        $owned = $raw['ownedItems'] ?? null;
        self::assertIsList($owned);
        self::assertContainsOnlyString($owned);

        return new RuleState(
            $raw['purseMinor'],
            self::inventory($raw['hold'] ?? null),
            self::inventory($raw['entrepot'] ?? null),
            $raw['activeHull'],
            $owned,
            new GuideCounters($guide['oilUnits'], $guide['profitMinor'], $guide['storedOilUnits']),
            $berth,
        );
    }

    /** @return array<string, int> */
    private static function inventory(mixed $raw): array
    {
        self::assertIsArray($raw);
        $inventory = [];
        foreach ($raw as $id => $units) {
            self::assertIsString($id);
            self::assertIsInt($units);
            $inventory[$id] = $units;
        }

        return $inventory;
    }

    /** @return list<mixed> */
    private static function file(string $kind): array
    {
        $raw = file_get_contents(RuleFixtures::sharedDataDir().\sprintf('/economy/%s-parity.json', $kind));
        self::assertIsString($raw);
        $data = json_decode($raw, true, 64, \JSON_THROW_ON_ERROR);
        self::assertIsArray($data);
        self::assertSame(1, $data['version'] ?? null);
        self::assertIsList($data['vectors'] ?? null);

        return $data['vectors'];
    }
}
