<?php

declare(strict_types=1);

namespace App\Tests\Functional;

use App\Market\MarketHistory;
use App\Market\MarketIndex;
use App\Market\MarketRules;
use Symfony\Bundle\FrameworkBundle\Console\Application;
use Symfony\Component\Clock\Test\ClockSensitiveTrait;
use Symfony\Component\Console\Tester\CommandTester;

/**
 * Regional market events on the server (docs/economy.md#regional-market-events). The test env
 * keeps markets calm (MARKET_EVENTS=0); these tests turn events on for their own kernels.
 *
 * @phpstan-import-type Event from \App\Market\RegionalEvents
 */
final class MarketEventsTest extends WebCase
{
    use ClockSensitiveTrait;
    private const VENICE = 'gn-3164603';
    private const BOARD = '/api/v1/markets/gn-3164603';
    private const JOIN = ['sceneId' => 'sea:mediterranean', 'hullId' => 'hero-merchant'];
    /** 2026-12-15 00:00 UTC in half-hour ticks. */
    private const DAY = 998_496;

    protected function setUp(): void
    {
        $_ENV['MARKET_EVENTS'] = $_SERVER['MARKET_EVENTS'] = '1';
        parent::setUp();
    }

    protected function tearDown(): void
    {
        $_ENV['MARKET_EVENTS'] = $_SERVER['MARKET_EVENTS'] = '0';
        parent::tearDown();
    }

    private function rules(): MarketRules
    {
        return static::getContainer()->get(MarketRules::class);
    }

    /**
     * The server's first event at Venice that raises a price on a good Venice lists.
     *
     * @return Event
     */
    private function veniceEvent(): array
    {
        $rules = $this->rules();
        $region = $rules->events()->region(self::VENICE);
        $listed = $rules->calmLines(self::VENICE, 1);
        foreach ($rules->events()->between(self::DAY, self::DAY + 48 * 90) as $e) {
            if ($e['region'] === $region && $e['valuePercent'] > 0 && isset($listed[$e['commodity']])) {
                return $e;
            }
        }
        self::fail('No event at Venice in 90 days.');
    }

    private function at(int $tick, int $seconds = 60): void
    {
        static::mockTime(new \DateTimeImmutable('@'.($tick * 1800 + $seconds)));
    }

    public function testAnEventMovesTheBoardAndAStockRowCrossesItsBoundaryExactly(): void
    {
        $rules = $this->rules();
        self::assertNotSame([], $rules->events()->between(self::DAY, self::DAY + 48 * 10), 'MARKET_EVENTS=1 reaches the container.');
        $e = $this->veniceEvent();
        $good = $e['commodity'];
        $calm = $rules->calmLines(self::VENICE, 1)[$good];
        $written = $e['start'] - 40;
        $this->db()->insert('port_stock', ['settlement_id' => self::VENICE, 'commodity_id' => $good, 'units' => intdiv($calm['target'], 2), 'tick' => $written]);

        $tick = $e['start'] + 20;
        $this->at($tick);
        $this->client->loginUser($this->user('Event Trader'));
        $this->postJson('/api/v1/movement/join', self::JOIN);
        self::assertResponseIsSuccessful();
        $this->client->request('GET', self::BOARD);
        $board = $this->json()['board'];
        $line = $board['lines'][$good];
        self::assertSame($rules->lines(self::VENICE, 1, $tick)[$good], $line);
        self::assertGreaterThan($calm['value'], $line['value']);
        self::assertSame($calm['flow'], $line['flow'], 'Recovery speed is kept.');
        $lots = $board['lots'][$good] ?? 0;
        self::assertSame($rules->advance(self::VENICE, 1, $good, intdiv($calm['target'], 2), $written, $tick), $board['stock'][$good] - $lots, 'Old line up to the start, the ramp tick by tick, then the event line.');
        // An untouched good sits at its calm target advanced through any event of its own.
        foreach ($board['lines'] as $id => $l) {
            if ($id !== $good) {
                self::assertSame($rules->rest(self::VENICE, 1, $id, $tick), $board['stock'][$id] - ($board['lots'][$id] ?? 0), $id);
            }
        }
        $events = array_column($board['events'], null, 'key');
        self::assertArrayHasKey($e['key'], $events);
        self::assertSame(['commodity' => $good, 'valuePercent' => $e['valuePercent'], 'active' => true], array_intersect_key($events[$e['key']], ['commodity' => 0, 'active' => 0, 'valuePercent' => 0]));
        self::assertNotSame('', $events[$e['key']]['label']);

        // An order fills at the event line.
        $total = $rules->quote($line, $board['stock'][$good], true, 3, $lots);
        self::assertNotNull($total);
        $this->postJson(self::BOARD, ['commodity' => $good, 'units' => 3, 'side' => 'buy', 'maxTotal' => $rules->limit($total, true), 'epoch' => 1, 'commandId' => 'event-buy-order-001']);
        self::assertResponseIsSuccessful();
        self::assertSame($total, $this->json()['receipt']['total']);
    }

    public function testEventEntriesReachTheFeedOnceAndOnlyStartedEventsAreShown(): void
    {
        $e = $this->veniceEvent();
        $this->at($e['start'] + 3);
        $cron = new CommandTester((new Application(self::$kernel ?? self::bootKernel()))->find('app:cron:run'));
        $cron->execute([]);
        $cron->assertCommandIsSuccessful();
        self::assertMatchesRegularExpression('/Market events: [1-9]\d* new\./', $cron->getDisplay());
        $count = fn (): int => (int) $this->db()->fetchOne("SELECT COUNT(*) FROM market_move WHERE kind = 'event'");
        $first = $count();
        self::assertSame(1, (int) $this->db()->fetchOne('SELECT COUNT(*) FROM market_move WHERE event_key = ?', [$e['key']]));
        $cron->execute([]);
        self::assertStringContainsString('Market events: 0 new.', $cron->getDisplay(), 'A second run writes nothing.');
        self::assertSame($first, $count());

        $this->client->loginUser($this->user('Feed Reader'));
        $this->client->request('GET', '/api/v1/markets/moves');
        $moves = array_values(array_filter($this->json()['moves'], static fn (array $m): bool => 'event' === $m['kind'] && $m['commodity'] === $e['commodity'] && 1000 * $e['start'] * 1800 === $m['atMs']));
        self::assertCount(1, $moves);
        self::assertSame(100 * $e['valuePercent'], $moves[0]['moveBp']);
        self::assertSame([$e['kind'], $e['region'], 1000 * 1800 * $e['end']], [$moves[0]['event']['kind'], $moves[0]['event']['region'], $moves[0]['event']['endMs']]);
        self::assertNotSame('', $moves[0]['event']['regionName']);

        $this->client->request('GET', '/api/v1/markets/events');
        $now = $this->json()['serverTimeMs'];
        $listed = array_column($this->json()['events'], null, 'key');
        self::assertArrayHasKey($e['key'], $listed);
        foreach ($listed as $event) {
            self::assertLessThanOrEqual($now, $event['startMs'], 'Nothing is told before it starts.');
        }
        $future = array_filter($this->rules()->events()->between($e['start'] + 4, $e['start'] + 48 * 10), static fn (array $x): bool => $x['start'] > $e['start'] + 3);
        self::assertNotSame([], $future);
        foreach ($future as $x) {
            self::assertArrayNotHasKey($x['key'], $listed);
        }
    }

    public function testTheIndexCacheFollowsTheShiftsInForce(): void
    {
        $e = $this->veniceEvent();
        $this->at($e['start'] - 1, 1700);
        $index = static::getContainer()->get(MarketIndex::class);
        $before = $index->snapshot()['goods'][$e['commodity']]['average'];
        $this->at($e['start'] + 20);
        $during = $index->snapshot()['goods'][$e['commodity']]['average'];
        self::assertGreaterThan($before, $during, 'The event tick is a new index, not the cached calm one.');
    }

    public function testTheHistoryRecordsAnEventMoveAndNamesTheEventOnTheChart(): void
    {
        $e = $this->veniceEvent();
        $history = static::getContainer()->get(MarketHistory::class);
        $this->at($e['start'] - 1, 1700);
        $history->record();
        $calm = $this->db()->fetchOne('SELECT COUNT(*) FROM market_history WHERE settlement_id = ? AND commodity_id = ?', [self::VENICE, $e['commodity']]);
        self::assertSame(0, (int) $calm, 'An untouched calm line writes nothing.');

        $this->at($e['start'] + 20);
        $history->record();
        $row = $this->db()->fetchAssociative('SELECT tick, buy_minor FROM market_history WHERE settlement_id = ? AND commodity_id = ?', [self::VENICE, $e['commodity']]);
        self::assertIsArray($row, 'The event moved the untouched line, so the cron wrote it.');
        self::assertSame($e['start'] + 20, (int) $row['tick']);

        $this->client->loginUser($this->user('Chart Reader'));
        $this->client->request('GET', '/api/v1/markets/history/'.$e['commodity'].'?port='.self::VENICE);
        self::assertResponseIsSuccessful();
        $series = $this->json()['history'];
        self::assertSame([$e['key']], array_column($series['events'], 'key'));
        self::assertSame([1000 * 1800 * $e['start'], 1000 * 1800 * $e['end'], true], [$series['events'][0]['startMs'], $series['events'][0]['endMs'], $series['events'][0]['active']]);
        self::assertSame((int) $row['buy_minor'], $series['points'][0]['buy']);

        $this->client->request('GET', '/api/v1/markets/history/'.$e['commodity']);
        self::assertContains($e['key'], array_column($this->json()['history']['events'], 'key'), 'The map average names events in every region.');
        foreach ($this->json()['history']['events'] as $x) {
            self::assertSame($e['commodity'], $x['commodity']);
        }
    }
}
