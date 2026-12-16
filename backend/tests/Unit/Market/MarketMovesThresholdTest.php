<?php

declare(strict_types=1);

namespace App\Tests\Unit\Market;

use App\Market\MarketMoves;
use PHPUnit\Framework\TestCase;

/** What counts as a large order (docs/economy.md#market-moves). */
final class MarketMovesThresholdTest extends TestCase
{
    public function testTheMoveIsSignedBasisPointsTruncatedTowardZero(): void
    {
        self::assertSame(500, MarketMoves::move(1000, 1050));
        self::assertSame(-1200, MarketMoves::move(1000, 880));
        self::assertSame(499, MarketMoves::move(10000, 10499));
        self::assertSame(-499, MarketMoves::move(1001, 951));
        self::assertSame(0, MarketMoves::move(0, 120), 'A free line has no meaningful move.');
    }

    public function testALargeOrderNeedsBothTheMoveAndTheValue(): void
    {
        self::assertTrue(MarketMoves::large(400, 5000));
        self::assertTrue(MarketMoves::large(-400, 5000));
        self::assertFalse(MarketMoves::large(399, 1_000_000));
        self::assertFalse(MarketMoves::large(-399, 1_000_000));
        self::assertFalse(MarketMoves::large(4000, 4999), 'A village order of a few units stays out of the feed.');
    }
}
