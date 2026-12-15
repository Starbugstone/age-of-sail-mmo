<?php

declare(strict_types=1);

namespace App\Tests\Unit\Faction;

use App\Faction\SignalRules;
use PHPUnit\Framework\TestCase;

/** The standing label the captain details show matches the game's allegiance() in atlas/factions.ts. */
final class AllegianceTest extends TestCase
{
    public function testTheLabelFollowsTheSharedTrustThreshold(): void
    {
        $rules = new SignalRules(__DIR__.'/../../../../shared/data');
        $terms = json_decode((string) file_get_contents(__DIR__.'/../../../../shared/data/economy/factions.json'), true, 8, \JSON_THROW_ON_ERROR);
        $trust = \is_array($terms) ? $terms['trust'] : null;
        self::assertIsInt($trust);

        self::assertSame('Merchants · Neutral', $rules->allegiance(0));
        self::assertSame('Merchants · Neutral', $rules->allegiance($trust - 1));
        self::assertSame('Merchants · Trusted', $rules->allegiance($trust));
        self::assertSame('Pirates', $rules->allegiance(-1));
        self::assertSame('Pirates', $rules->allegiance(1 - $trust));
        self::assertSame('Pirates · Trusted', $rules->allegiance(-$trust));
    }
}
