<?php

declare(strict_types=1);

namespace App\Tests\Unit\Movement;

use App\Movement\MerchantSpacing;
use App\Movement\PassageClock;
use PHPUnit\Framework\TestCase;

final class MerchantSpacingTest extends TestCase
{
    public function testACatchUpAtTheHomeQuayAccountsForTheEndOfTheRoundTrip(): void
    {
        // The slow ship finishes 3 s past home. The faster one would finish
        // only 5 s astern on the other side of the wrap. A third has open water.
        $ships = [7 => [3013000, 55], 14 => [1838000, 120], 27 => [0, 85]];
        $paces = MerchantSpacing::paces(4000000, 1800000, $ships);
        self::assertSame([7 => 55, 14 => 119, 27 => 85], $paces);
        self::assertEquals($paces, MerchantSpacing::paces(4000000, 1800000, array_reverse($ships, true)));
    }

    public function testAStormHoldsEvenCoincidentShipsAndTheyEaseApartOnRelease(): void
    {
        $held = array_fill(1, 44, [122000, 0]);
        self::assertSame(array_fill(1, 44, 0), MerchantSpacing::paces(5760000, 1800000, $held));
        $ships = array_fill(1, 44, [122000, 40]);
        for ($i = 0; $i < 5; ++$i) {
            $paces = MerchantSpacing::paces(5760000, 1800000, $ships);
            self::assertEquals($paces, MerchantSpacing::paces(5760000, 1800000, array_reverse($ships, true)));
            foreach ($paces as $id => $pace) {
                self::assertGreaterThanOrEqual(30, $pace);
                self::assertLessThanOrEqual(40, $pace);
                $ships[$id] = [$ships[$id][0] + PassageClock::advance(1800000, $pace), 40];
            }
        }
        self::assertSame(44, count(array_unique(array_column($ships, 0))));
        self::assertSame(array_fill(1, 44, 40), MerchantSpacing::paces(5760000, 1800000, $ships));
    }
}
