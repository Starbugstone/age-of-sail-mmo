<?php

declare(strict_types=1);

namespace App\Tests\Functional;

use App\Captain\CaptainRoster;
use App\Market\MarketBook;
use App\Movement\MovementData;
use App\World\WorldMap;
use Symfony\Component\Clock\Test\ClockSensitiveTrait;

final class MarketBookTest extends WebCase
{
    use ClockSensitiveTrait;

    private const HOME = 'gn-3164603';
    private const BOOK = '/api/v1/market-book';

    public function testJournalCutoffAndLateArrival(): void
    {
        $now = static::mockTime('2026-12-17 12:00:00 UTC')->now();
        $cutoff = (int) $now->modify('-14 days')->format('Uv');
        foreach ([$cutoff - 1, $cutoff, $cutoff + 1] as $at) {
            $this->db()->insert('market_stock_change', ['port_id' => self::HOME, 'commodity_id' => 'grain', 'changed_ms' => $at, 'previous_state' => '{}']);
        }
        $book = static::getContainer()->get(MarketBook::class);
        self::assertSame(1, $book->pruneStockChanges($now));
        self::assertSame([$cutoff, $cutoff + 1], array_map('intval', $this->db()->fetchFirstColumn('SELECT changed_ms FROM market_stock_change ORDER BY changed_ms')));
        self::assertSame(0, $book->pruneStockChanges($now));

        $id = $this->user('Late return')->getId();
        self::assertNotNull($id);
        $town = static::getContainer()->get(WorldMap::class)->settlement(self::HOME);
        self::assertNotNull($town);
        $quay = $town['quay'];
        $pose = new \App\Movement\Pose($quay['x'], $quay['z'], 0, 0);
        foreach ([350, 480] as $hours) {
            self::assertSame(0, $book->observe($id, self::HOME, $cutoff + (336 - $hours) * 3600000, 'hail', true, 'Windbound'));
        }
        $book->arrival($id, $pose, $cutoff - 1);
        self::assertSame([], $book->entries($id));
        $book->arrival($id, $pose, $cutoff);
        self::assertSame($cutoff, $book->entries($id)[self::HOME]['observedAt']);
    }

    public function testEveryHomeHasThreeSpacedSeaPortsAndTheTownNextDoor(): void
    {
        $book = static::getContainer()->get(MarketBook::class);
        $guard = static::getContainer()->get(MovementData::class)->coastGuard();
        $towns = array_column(static::getContainer()->get(WorldMap::class)->region()['settlements'], null, 'id');
        $homes = array_filter($towns, static fn (array $t) => 1 === $t['rank']);
        self::assertCount(32, $homes);
        foreach ($homes as $home => $town) {
            $ports = $book->seeds($home);
            self::assertSame($home, $ports[0]);
            $away = static fn (string $id): float => hypot($towns[$id]['pos']['x'] - $town['pos']['x'], $towns[$id]['pos']['z'] - $town['pos']['z']);
            $nearest = \INF;
            foreach ($towns as $id => $t) {
                if ($t['rank'] <= 3 && $id !== $home) {
                    $nearest = min($nearest, $away($id));
                }
            }
            self::assertContains($nearest, array_map($away, $ports));
            foreach ($ports as $port) {
                self::assertNull($guard->check($towns[$port]['harbour']['x'], $towns[$port]['harbour']['z']), $towns[$port]['name']);
            }
            $large = array_slice($ports, 0, 4);
            self::assertCount(4, $large);
            foreach ($large as $i => $port) {
                $t = $towns[$port];
                self::assertLessThanOrEqual(2, $t['rank']);
                foreach (array_slice($large, 0, $i) as $other) {
                    $p = $towns[$other]['pos'];
                    self::assertGreaterThanOrEqual(50000, hypot($p['x'] - $t['pos']['x'], $p['z'] - $t['pos']['z']));
                }
            }
        }
        self::assertSame(['Venice', 'Piran', 'Pula', 'Rimini', 'Chioggia'], array_map(static fn ($id) => $towns[$id]['name'], $book->seeds(self::HOME)));
    }

    public function testNewestWinsInEitherOrder(): void
    {
        $user = $this->user('Navigator');
        $book = static::getContainer()->get(MarketBook::class);
        $t = 1797163200000;
        foreach ([[2, 2], [1, 2], [3, 3], [2, 3]] as [$i, $expected]) {
            $book->observe($user->getId(), self::HOME, $t + $i, 1 === $i ? 'hail' : 'docked');
            $entries = $book->entries($user->getId());
            self::assertCount(1, $entries);
            self::assertSame('docked', $entries[self::HOME]['source']);
            self::assertSame($t + $expected, $entries[self::HOME]['observedAt']);
        }
    }

    public function testPrivateFrozenMarkets(): void
    {
        $clock = static::mockTime('2026-12-13 12:00:00 UTC');
        $user = $this->user('Marina', true);
        $other = $this->user('Stranger');
        $this->client->loginUser($user);
        static::getContainer()->get(CaptainRoster::class)->commission($user, 'Marina', self::HOME);
        $paths = ['/api/v1/markets/'.self::HOME.'/leads', '/api/v1/markets/product/grain?ports='.self::HOME, '/api/v1/markets/product/grain/survey'];
        $this->client->request('GET', self::BOOK);
        $entries = $this->json()['entries'];
        self::assertCount(5, $entries);
        self::assertSame('seeded', $entries[self::HOME]['source']);
        $this->client->request('GET', $paths[0]);
        $count = 0;
        foreach ($this->json()['leads']['buy'] as $good => $buyers) {
            foreach ($buyers as $buyer) {
                ++$count;
                $entry = $entries[$buyer['port']];
                self::assertSame($entry['observedAt'], $buyer['observedAt']);
                self::assertSame($entry['goods'][$good]['sell'], $buyer['sell']);
                self::assertSame('seeded', $buyer['source']);
            }
        }
        self::assertGreaterThan(0, $count);
        foreach (array_slice($paths, 1) as $path) {
            $this->client->request('GET', $path);
            foreach ($this->json()['offers'] as $offer) {
                self::assertSame($entries[$offer['port']]['goods']['grain']['buy'], $offer['buy']);
                self::assertSame('seeded', $offer['source']);
            }
        }
        $this->client->request('GET', '/api/v1/markets/gn-3181402');
        self::assertSame([], $this->json()['board']['quotes']);
        $this->client->request('GET', '/api/v1/markets/product/grain?ports=gn-3181402');
        self::assertSame([], $this->json()['offers']);
        $this->client->request('GET', '/api/v1/markets/gn-3181402/leads');
        self::assertSame([], $this->json()['leads']['buy']);
        $this->client->request('GET', '/api/v1/markets/history/grain?port=gn-3181402');
        self::assertResponseStatusCodeSame(403);
        $clock->sleep(1);
        $this->dock();
        $this->client->request('GET', self::BOOK.'?port='.self::HOME);
        self::assertSame('docked', $this->json()['entries'][self::HOME]['source']);
        $this->client->loginUser($other);
        $this->client->request('GET', self::BOOK);
        self::assertSame([], $this->json()['entries']);
    }

    public function testLaterCommissionKeepsEarlierPricesAndLiveQuayUsesCurrentStock(): void
    {
        $clock = static::mockTime('2026-12-13 12:00:00 UTC');
        $user = $this->user('Admiral');
        $this->fundBank($user);
        $container = static::getContainer();
        $roster = $container->get(CaptainRoster::class);
        $roster->commission($user, 'First sailor', self::HOME);
        $book = $container->get(MarketBook::class);
        $first = $book->entries($user->getId());
        $clock->sleep(60);
        $roster->commission($user, 'Second sailor', 'gn-3128760');
        $next = $book->entries($user->getId());
        self::assertCount(10, $next);
        self::assertSame($first[self::HOME], $next[self::HOME]);
        $admin = $this->user('Harbour inspector', true);
        $market = $container->get(\App\Market\PortMarket::class);
        $port = 'gn-3128760';
        $line = $market->listings($port, 1)['grain'];
        $market->adjust($admin, ['id' => $port, 'rank' => 1], 'grain', 0, $line['stock'], 100, 100, 99999, 1, false);
        $this->client->loginUser($user);
        $this->client->request('GET', '/api/v1/markets/'.$port);
        self::assertSame($next[$port]['snapshot']['grain']['quote']['buy'], $this->json()['board']['quotes']['grain']['buy']);
        $clock->sleep(5);
        $this->postJson('/api/v1/movement/join', ['sceneId' => 'sea:mediterranean', 'hullId' => 'hero-merchant']);
        $this->postJson('/api/v1/movement/dock/'.$port, ['epoch' => $this->json()['epoch']]);
        self::assertResponseIsSuccessful();
        $this->client->request('GET', '/api/v1/markets/'.$port);
        self::assertSame(99999, $this->json()['board']['lines']['grain']['value']);
        self::assertSame('docked', $this->json()['board']['lines']['grain']['source']);
    }

    public function testGuestBookEndsWithSession(): void
    {
        $this->postJson('/api/v1/auth/guest', []);
        $this->dock();
        $this->client->request('GET', self::BOOK);
        self::assertSame('docked', $this->json()['entries'][self::HOME]['source']);
        self::assertSame([], $this->json()['entries'][self::HOME]['goods']);
        self::assertArrayNotHasKey('severeFood', $this->json()['entries'][self::HOME]);
        self::assertSame(0, (int) $this->db()->fetchOne('SELECT COUNT(*) FROM market_book_entry'));
        $this->postJson('/api/v1/auth/logout', []);
        $this->postJson('/api/v1/auth/guest', []);
        $this->client->request('GET', self::BOOK);
        self::assertSame([], $this->json()['entries']);
    }

    public function testShoreReportsRevealUnobservedShortagesWithoutGivingQuotes(): void
    {
        $clock = static::mockTime('2026-12-13 12:00:00 UTC');
        $user = $this->user('Navigator');
        $admin = $this->user('Storekeeper', true);
        $container = static::getContainer();
        $container->get(CaptainRoster::class)->commission($user, 'Navigator', self::HOME);
        $market = $container->get(\App\Market\PortMarket::class);
        $set = static function (string $id, int $amount) use ($market, $admin): void {
            foreach (\App\Market\FoodStores::IDS as $good) {
                $item = $market->listings($id, 4)[$good] ?? null;
                if ($item) {
                    $market->adjust($admin, ['id' => $id, 'rank' => 4], $good, $item['revision'], $item['stock'], $amount, 100, 200, 0, false);
                }
            }
        };
        $set('gn-3181402', 9);
        $set('gn-3181051', 10);
        $this->client->loginUser($user);
        $this->client->request('GET', '/api/v1/market-notes');
        self::assertSame([], $this->json()['reports']);
        self::assertNull($this->json()['bulletin']);
        $clock->sleep(1);
        $this->dock();
        $this->client->request('GET', '/api/v1/market-notes');
        self::assertResponseIsSuccessful();
        $now = (int) $clock->now()->format('Uv');
        self::assertSame(self::HOME, $this->json()['bulletin']['port']);
        self::assertSame($now, $this->json()['bulletin']['issuedAt']);
        self::assertNotEmpty($this->json()['bulletin']['arrivals']);
        self::assertSame([
            ['port' => 'gn-3181402', 'observedAt' => $now, 'source' => 'harbour', 'severity' => 'severe'],
            ['port' => 'gn-3181051', 'observedAt' => $now, 'source' => 'tavern'],
        ], $this->json()['reports']);
        $this->client->request('GET', self::BOOK);
        self::assertArrayNotHasKey('gn-3181402', $this->json()['entries']);
        $this->client->request('GET', '/api/v1/markets/product/grain?ports=gn-3181051');
        self::assertSame([], $this->json()['offers']);
        $this->db()->update('port_stock', ['units' => 25], ['settlement_id' => 'gn-3181402', 'commodity_id' => 'grain']);
        $this->client->request('GET', '/api/v1/market-notes');
        self::assertSame(['gn-3181051'], array_column($this->json()['reports'], 'port'));
        $clock->sleep(600);
        $this->client->request('GET', '/api/v1/market-notes');
        self::assertSame([], $this->json()['reports']);
        self::assertNull($this->json()['bulletin']);
    }

    private function dock(): void
    {
        $this->postJson('/api/v1/movement/join', ['sceneId' => 'sea:mediterranean', 'hullId' => 'hero-merchant']);
        $this->postJson('/api/v1/movement/dock/'.self::HOME, ['epoch' => $this->json()['epoch']]);
        self::assertResponseIsSuccessful();
    }
}
