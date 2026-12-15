<?php

declare(strict_types=1);

namespace App\Tests\Functional;

use App\Economy\LedgerAudit;
use App\Entity\User;
use App\Market\MarketMoves;
use App\Market\MarketRules;
use Symfony\Component\Clock\Test\ClockSensitiveTrait;

/** The market moves feed (docs/economy.md#market-moves). */
final class MarketMovesTest extends WebCase
{
    use ClockSensitiveTrait;
    private const VENICE = '/api/v1/markets/gn-3164603';
    private const FEED = '/api/v1/markets/moves';
    private const JOIN = ['sceneId' => 'sea:mediterranean', 'hullId' => 'hero-merchant'];

    public function testALargeOrderIsReportedOnceUnderTheCaptainsName(): void
    {
        static::mockTime('2026-12-15 12:00:00 UTC');
        $this->smallGrainLine();
        $trader = $this->trader('Grain Baron');
        // About 1.8% on a 100-sack line: below the threshold.
        $this->order('small-grain-order-01', 'buy', 10);
        self::assertResponseIsSuccessful();
        self::assertSame(0, $this->moves());
        $big = $this->order('large-grain-order-01', 'buy', 30);
        self::assertResponseIsSuccessful();
        self::assertSame(1, $this->moves());
        // A replayed command returns its receipt and writes nothing.
        $this->postJson(self::VENICE, $big);
        self::assertResponseIsSuccessful();
        self::assertSame(1, $this->moves());

        $this->client->request('GET', self::FEED);
        $move = $this->json()['moves'][0];
        self::assertSame(['kind' => 'order', 'port' => 'gn-3164603', 'portName' => 'Venice', 'commodity' => 'grain', 'side' => 'buy', 'units' => 30, 'captain' => 'Grain Baron', 'own' => true], array_intersect_key($move, array_flip(['kind', 'port', 'portName', 'commodity', 'side', 'units', 'captain', 'own'])));
        self::assertGreaterThanOrEqual(MarketMoves::THRESHOLD_BP, $move['moveBp']);
        self::assertSame(MarketMoves::move($move['priceBefore'], $move['priceAfter']), $move['moveBp']);
        self::assertSame(1000 * (new \DateTimeImmutable('2026-12-15 12:00:00 UTC'))->getTimestamp(), $move['atMs']);
        self::assertSame(['watch' => 8, 'thresholdBp' => 500], $this->json()['limits']);
        // With live order pricing the move ends at the price the board now posts for the next unit.
        $this->client->request('GET', self::VENICE);
        $board = $this->json()['board'];
        $rules = static::getContainer()->get(MarketRules::class);
        self::assertSame($rules->mid($board['lines']['grain'], $board['stock']['grain'] - ($board['lots']['grain'] ?? 0)), $move['priceAfter']);

        $this->client->loginUser($this->user('Onlooker'));
        $this->client->request('GET', self::FEED);
        self::assertSame(['Grain Baron', false], [$this->json()['moves'][0]['captain'], $this->json()['moves'][0]['own']]);
        self::assertNull($this->json()['mine'], 'An account without a captain reads the public feed only.');
        self::assertSame([], static::getContainer()->get(LedgerAudit::class)->checkAll());
        self::assertNotNull($trader->getId());
    }

    public function testAnOptOutShowsAMerchantEverywhereTheFeedAppears(): void
    {
        static::mockTime('2026-12-15 12:00:00 UTC');
        $this->smallGrainLine();
        $watcher = $this->trader('Quay Watcher');
        $this->sendJson('PUT', '/api/v1/markets/watch', ['goods' => ['grain']]);
        self::assertSame(['grain'], $this->json()['mine']['watch']);
        $trader = $this->trader('Private Factor');
        $this->order('private-grain-order-1', 'buy', 30);
        self::assertResponseIsSuccessful();

        $crawler = $this->client->request('GET', '/account');
        self::assertSelectorTextContains('#market-h', 'Market moves');
        $this->client->submit($crawler->selectButton('Save market name')->form(), ['marketName' => 'hidden']);
        self::assertResponseRedirects('/account#market-h');
        self::assertContains('account.market_name', $this->auditTypes());
        $this->client->request('POST', '/account/market-name', ['marketName' => 'shown', '_token' => 'forged']);
        self::assertResponseStatusCodeSame(403);

        $this->client->request('GET', self::FEED);
        self::assertNull($this->json()['moves'][0]['captain']);
        self::assertNull($this->json()['mine']['name']);
        $this->client->loginUser($watcher);
        $this->client->request('GET', self::FEED.'?away=1');
        self::assertNull($this->json()['moves'][0]['captain'], 'The public feed calls them a merchant.');
        self::assertSame('Quay Watcher', $this->json()['mine']['name']);
        $away = $this->json()['mine']['away']['entries'];
        self::assertCount(1, $away);
        self::assertNull($away[0]['captain'], 'So does the "while you were away" summary.');
        self::assertNotNull($trader->getId());
    }

    public function testGuestsNeitherAppearNorReadTheFeed(): void
    {
        static::mockTime('2026-12-15 12:00:00 UTC');
        $this->postJson('/api/v1/auth/guest', []);
        self::assertResponseIsSuccessful();
        $this->postJson('/api/v1/movement/join', self::JOIN);
        self::assertResponseIsSuccessful();
        $this->postJson(self::VENICE, ['commodity' => 'grain', 'units' => 30, 'side' => 'buy', 'maxTotal' => 5700, 'epoch' => 1, 'commandId' => 'guest-grain-order-01']);
        self::assertResponseStatusCodeSame(401, 'Guests trade only in their page (docs/movement-sync.md#guests).');
        $this->client->request('GET', self::FEED);
        self::assertResponseStatusCodeSame(401);
        $this->sendJson('PUT', '/api/v1/markets/watch', ['goods' => ['grain']]);
        self::assertResponseStatusCodeSame(401);
        self::assertSame(0, $this->moves());
    }

    public function testTheAwaySummaryStartsAfterTheSeenMarkAndSkipsOwnOrders(): void
    {
        $clock = static::mockTime('2026-12-15 12:00:00 UTC');
        $this->smallGrainLine();
        $watcher = $this->trader('Grain Watcher');
        $this->client->request('GET', self::FEED.'?away=1');
        self::assertSame(['watch' => [], 'carried' => [], 'seenId' => null, 'name' => 'Grain Watcher', 'away' => ['entries' => [], 'more' => false]], $this->json()['mine']);
        // Carrying grain counts like watching it.
        $this->order('watcher-grain-order-1', 'buy', 5);
        $trader = $this->trader('Busy Factor');
        $this->order('busy-grain-order-0001', 'buy', 30);
        $this->client->request('GET', self::FEED.'?away=1');
        self::assertSame([], $this->json()['mine']['away']['entries'], 'A captain never hears of their own order.');

        $this->client->loginUser($watcher);
        $this->client->request('GET', self::FEED.'?away=1');
        self::assertSame(['grain'], $this->json()['mine']['carried']);
        $entries = $this->json()['mine']['away']['entries'];
        self::assertSame([['buy', 30, 'Busy Factor']], array_map(static fn (array $e): array => [$e['side'], $e['units'], $e['captain']], $entries));
        $id = $entries[0]['id'];
        $this->postJson(self::FEED.'/seen', ['throughId' => $id + 1000]);
        self::assertSame($id, $this->json()['seenId'], 'The mark never passes the newest entry.');
        $this->postJson(self::FEED.'/seen', ['throughId' => 1]);
        self::assertSame($id, $this->json()['seenId'], 'The mark never goes back.');
        $this->client->request('GET', self::FEED.'?away=1');
        self::assertSame([], $this->json()['mine']['away']['entries']);

        $clock->sleep(60);
        $this->client->loginUser($trader);
        $this->postJson('/api/v1/movement/join', self::JOIN);
        $this->order('busy-grain-order-0002', 'sell', 30, 2);
        self::assertResponseIsSuccessful();
        $this->client->loginUser($watcher);
        $this->client->request('GET', self::FEED.'?away=1');
        $entries = $this->json()['mine']['away']['entries'];
        self::assertSame([['sell', 'Busy Factor']], array_map(static fn (array $e): array => [$e['side'], $e['captain']], $entries));
        self::assertLessThanOrEqual(-MarketMoves::THRESHOLD_BP, $entries[0]['moveBp']);
        self::assertCount(2, $this->json()['moves']);
    }

    public function testWatchedGoodsAreBoundedAndValidated(): void
    {
        static::mockTime('2026-12-15 12:00:00 UTC');
        $this->trader('Choosy Captain');
        foreach ([
            [['goods' => ['grain', 'salt', 'wine', 'timber', 'olive-oil', 'fresh-fish', 'salted-fish', 'glass', 'spices']], 'invalid_watch'],
            [['goods' => ['grain', 'grain']], 'invalid_watch'],
            [['goods' => ['gold-bars']], 'unknown_goods'],
            [['goods' => 'grain'], 'invalid_input'],
            [['goods' => [], 'captainId' => 1], 'invalid_input'],
        ] as [$body, $code]) {
            $this->sendJson('PUT', '/api/v1/markets/watch', $body);
            self::assertResponseStatusCodeSame(422);
            self::assertSame($code, $this->errorCode());
        }
        $this->sendJson('PUT', '/api/v1/markets/watch', ['goods' => ['spices', 'grain']]);
        self::assertSame(['spices', 'grain'], $this->json()['mine']['watch']);
        $this->sendJson('PUT', '/api/v1/markets/watch', ['goods' => []]);
        self::assertSame([], $this->json()['mine']['watch']);
        $this->postJson(self::FEED.'/seen', ['throughId' => 0]);
        self::assertSame('invalid_input', $this->errorCode());
        $this->client->loginUser($this->user('No Captain Yet'));
        $this->sendJson('PUT', '/api/v1/markets/watch', ['goods' => ['grain']]);
        self::assertSame('no_captain', $this->errorCode());
    }

    public function testTheFeedKeepsADayAndTheCronPrunesAfterAWeek(): void
    {
        static::mockTime('2026-12-15 12:00:00 UTC');
        $db = $this->db();
        foreach (['2026-12-15 11:00:00', '2026-12-14 11:00:00', '2026-12-08 13:00:00', '2026-12-08 11:00:00', '2026-12-01 00:00:00'] as $i => $at) {
            $db->insert('market_move', ['kind' => 'event', 'settlement_id' => 'gn-3164603', 'commodity_id' => 'grain', 'move_bp' => 900 + $i, 'created_at' => $at]);
        }
        $this->client->loginUser($this->user('Old Salt'));
        $this->client->request('GET', self::FEED);
        self::assertSame([900], array_column($this->json()['moves'], 'moveBp'), 'The public feed shows the last 24 hours.');
        self::assertNull($this->json()['moves'][0]['side']);

        $moves = static::getContainer()->get(MarketMoves::class);
        self::assertSame(2, $moves->prune(new \DateTimeImmutable('2026-12-15 12:00:00 UTC')));
        self::assertSame(['900', '901', '902'], array_map('strval', $db->fetchFirstColumn('SELECT move_bp FROM market_move ORDER BY id')));
    }

    /** A 100-sack grain line at Venice: an order of 30 sacks moves its price by about 5.4%. */
    private function smallGrainLine(): void
    {
        $this->db()->insert('port_stock', ['settlement_id' => 'gn-3164603', 'commodity_id' => 'grain', 'units' => 100, 'tick' => 0, 'reserve_units' => 100]);
    }

    private function trader(string $name): User
    {
        $user = $this->user($name);
        $this->client->loginUser($user);
        $this->postJson('/api/v1/movement/join', self::JOIN);
        self::assertResponseIsSuccessful();

        return $user;
    }

    /**
     * Prices the order from the current board (the one place to change when orders change shape).
     *
     * @return array<string, mixed>
     */
    private function order(string $commandId, string $side, int $units, int $epoch = 1): array
    {
        $this->client->request('GET', self::VENICE);
        $board = $this->json()['board'];
        $rules = static::getContainer()->get(MarketRules::class);
        $buy = 'buy' === $side;
        $total = $rules->quote($board['lines']['grain'], $board['stock']['grain'], $buy, $units, $board['lots']['grain'] ?? 0);
        self::assertNotNull($total);
        $order = ['commodity' => 'grain', 'units' => $units, 'side' => $side, ($buy ? 'maxTotal' : 'minTotal') => $rules->limit($total, $buy), 'epoch' => $epoch, 'commandId' => $commandId];
        $this->postJson(self::VENICE, $order);

        return $order;
    }

    private function moves(): int
    {
        return (int) $this->db()->fetchOne('SELECT COUNT(*) FROM market_move');
    }
}
