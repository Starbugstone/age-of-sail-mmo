<?php

declare(strict_types=1);

namespace App\Tests\Unit\Captain;

use App\Captain\LookInput;
use App\Economy\InvalidInput;
use App\Tests\Captains;
use PHPUnit\Framework\Attributes\DataProvider;
use PHPUnit\Framework\TestCase;

final class LookInputTest extends TestCase
{
    public function testAcceptsAPaletteLookInWardrobeOrder(): void
    {
        $look = ['queue' => false, 'sash' => 'Gold', 'skin' => 'Ebony', 'hair' => 'Silver', 'coat' => 'Juniper', 'hat' => false, 'beard' => true];
        self::assertSame(
            ['skin' => 'Ebony', 'hair' => 'Silver', 'coat' => 'Juniper', 'sash' => 'Gold', 'hat' => false, 'beard' => true, 'queue' => false],
            LookInput::parse($look, Captains::catalog()),
        );
    }

    public function testAcceptsBothFiguresAndOldOutfitsWithoutASelection(): void
    {
        $catalog = Captains::catalog();
        self::assertSame(Captains::LOOK, LookInput::parse(Captains::LOOK, $catalog));
        foreach ([false, true] as $female) {
            $look = Captains::LOOK + ['female' => $female];
            self::assertSame($look, LookInput::parse($look, $catalog));
        }
    }

    /** @return iterable<string, array{mixed, string}> */
    public static function badLooks(): iterable
    {
        $ok = Captains::LOOK;
        yield 'not an object' => ['Honey', 'look'];
        yield 'a list' => [['Honey'], 'look'];
        yield 'unknown colour' => [['skin' => 'Green'] + $ok, 'look.skin'];
        yield 'colour by hex' => [['coat' => '#21476b'] + $ok, 'look.coat'];
        yield 'html' => [['hair' => '<script>alert(1)</script>'] + $ok, 'look.hair'];
        yield 'long string' => [['sash' => str_repeat('a', 10_000)] + $ok, 'look.sash'];
        yield 'toggle as string' => [['hat' => 'true'] + $ok, 'look.hat'];
        yield 'toggle as int' => [['beard' => 1] + $ok, 'look.beard'];
        yield 'figure as string' => [['female' => 'true'] + $ok, 'look.female'];
        yield 'figure as null' => [['female' => null] + $ok, 'look.female'];
        yield 'missing slot' => [array_diff_key($ok, ['queue' => true]), 'look.queue'];
        yield 'extra field' => [$ok + ['purseMinor' => 999999], 'look.purseMinor'];
    }

    #[DataProvider('badLooks')]
    public function testRefusesAnythingOutsideTheWardrobe(mixed $look, string $field): void
    {
        try {
            LookInput::parse($look, Captains::catalog());
            self::fail('Accepted an invalid look.');
        } catch (InvalidInput $e) {
            self::assertArrayHasKey($field, $e->fields);
        }
    }
}
