<?php

declare(strict_types=1);

namespace App\Tests\Functional;

use App\Admin\Stats;
use Symfony\Component\Clock\Test\ClockSensitiveTrait;

/**
 * The admin "online" readings follow the movement lease the game renews on the shared sea,
 * not the retired client position reports (player_presence), which no game build sends.
 */
final class AdminPresenceTest extends WebCase
{
    use ClockSensitiveTrait;

    public function testASailingCaptainIsOnlineUntilTheLeaseEnds(): void
    {
        $clock = static::mockTime('2026-12-13 12:00:00 UTC');
        $player = $this->user('Anne Bonny');
        $this->client->loginUser($player);
        $this->postJson('/api/v1/movement/join', ['sceneId' => 'sea:mediterranean', 'hullId' => 'hero-merchant']);
        self::assertResponseIsSuccessful();
        $leaseUntilMs = $this->json()['leaseUntilMs'];
        self::assertIsInt($leaseUntilMs);
        self::assertSame(0, (int) $this->db()->fetchOne('SELECT COUNT(*) FROM player_presence'), 'The game writes no client presence report.');

        $admin = $this->user('Harbour Master', admin: true);
        $this->client->loginUser($admin);
        $this->client->request('GET', '/admin/users/'.$player->getId());
        self::assertResponseIsSuccessful();
        self::assertSelectorTextContains('#presence-h + p .badge', 'Online');
        self::assertSelectorTextContains('section[aria-labelledby="presence-h"] tbody', 'At sea');

        $this->client->request('GET', '/admin');
        self::assertSelectorTextContains('.tile.hero .value', '1');
        self::assertSelectorTextContains('.tile.hero .detail', '1 at sea · 0 in port');
        self::assertSame(['online' => 1, 'atSea' => 1, 'inPort' => 0, 'guestsOnline' => 0], array_intersect_key(
            self::getContainer()->get(Stats::class)->overview(),
            ['online' => 0, 'atSea' => 0, 'inPort' => 0, 'guestsOnline' => 0],
        ));

        // The tab closes: no more syncs. The lease runs out and the account is offline.
        $clock->sleep(($leaseUntilMs - (int) $clock->now()->format('Uv')) / 1000 + 1);
        $this->client->request('GET', '/admin/users/'.$player->getId());
        self::assertSelectorTextContains('#presence-h + p .badge', 'Offline');
        $this->client->request('GET', '/admin');
        self::assertSelectorTextContains('.tile.hero .value', '0');
    }

    public function testAGuestCountsApartFromPlayers(): void
    {
        static::mockTime('2026-12-13 12:00:00 UTC');
        $this->postJson('/api/v1/auth/guest', []);
        self::assertResponseIsSuccessful();
        $this->postJson('/api/v1/movement/join', ['sceneId' => 'sea:mediterranean', 'hullId' => 'hero-merchant']);
        self::assertResponseIsSuccessful();

        $stats = self::getContainer()->get(Stats::class)->overview();
        self::assertSame(0, $stats['online']);
        self::assertSame(1, $stats['guestsOnline']);
    }
}
