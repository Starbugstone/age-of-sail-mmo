<?php

declare(strict_types=1);

namespace App\Tests\Unit\Economy;

use App\Economy\CommandInput;
use App\Economy\CommandKey;
use App\Economy\Rejection;
use App\Economy\RulesVersion;
use App\Tests\Captains;
use PHPUnit\Framework\Attributes\DataProvider;
use PHPUnit\Framework\TestCase;

final class CommandInputTest extends TestCase
{
    /** @return iterable<string, array{mixed}> */
    public static function badQuantities(): iterable
    {
        foreach (['0' => 0, 'minus one' => -1, 'over max' => 10_001, 'fraction' => 1.5, 'float five' => 5.0, 'string' => '5', 'exponent' => 1e3, 'null' => null, 'true' => true, 'array' => [], 'huge' => \PHP_INT_MAX, 'bigint string' => '9223372036854775808'] as $name => $v) {
            yield (string) $name => [$v];
        }
    }

    #[DataProvider('badQuantities')]
    public function testQuantityIsAJsonIntegerInRange(mixed $value): void
    {
        self::assertNull(CommandInput::quantity($value));
    }

    public function testValidValues(): void
    {
        self::assertSame(1, CommandInput::quantity(1));
        self::assertSame(10_000, CommandInput::quantity(10_000));
        self::assertSame(0, CommandInput::amountMinor(0));
        self::assertNull(CommandInput::amountMinor(-1));
        self::assertNull(CommandInput::amountMinor(1_000_000_000_001));
        self::assertSame('olive-oil', CommandInput::catalogId('olive-oil'));
        self::assertSame('3f2b8c1e-9d4a-4c6b-8e2f-1a2b3c4d5e6f', CommandInput::commandKey('3f2b8c1e-9d4a-4c6b-8e2f-1a2b3c4d5e6f'));
    }

    /** @return iterable<string, array{mixed}> */
    public static function badIds(): iterable
    {
        foreach (['gold?' => 'gold?', 'path' => '../x', 'long' => str_repeat('a', 500), 'empty' => '', 'int' => 123, 'upper' => 'Salt', 'trailing dash' => 'salt-', 'space' => 'olive oil', 'null' => null] as $name => $v) {
            yield $name => [$v];
        }
    }

    #[DataProvider('badIds')]
    public function testCatalogIdShape(mixed $value): void
    {
        self::assertNull(CommandInput::catalogId($value));
    }

    public function testCommandKeyShape(): void
    {
        foreach (['short', str_repeat('a', 65), 'has space in it here', "line\nbreak-0123456789", 12345678901234567, null] as $bad) {
            self::assertNull(CommandInput::commandKey($bad));
        }
    }

    public function testRequestHashIsCanonical(): void
    {
        $a = CommandKey::hash('trade', ['quantity' => 5, 'side' => 'buy', 'commodityId' => 'salt']);
        $b = CommandKey::hash('trade', ['commodityId' => 'salt', 'side' => 'buy', 'quantity' => 5]);
        self::assertSame($a, $b, 'Key order does not matter.');
        self::assertSame(32, \strlen($a));
        self::assertNotSame($a, CommandKey::hash('trade', ['commodityId' => 'salt', 'side' => 'buy', 'quantity' => 6]));
        self::assertNotSame($a, CommandKey::hash('transfer', ['commodityId' => 'salt', 'side' => 'buy', 'quantity' => 5]));
    }

    public function testRulesVersionHeader(): void
    {
        $rules = new RulesVersion(Captains::catalog());
        self::assertNull($rules->check(null));
        self::assertNull($rules->check($rules->current()));
        $changed = $rules->check('000000000000');
        self::assertInstanceOf(Rejection::class, $changed);
        self::assertSame('rules_changed', $changed->code);
        self::assertSame($rules->current(), $changed->details['rulesVersion']);
    }
}
