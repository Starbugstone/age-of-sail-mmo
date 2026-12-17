<?php

declare(strict_types=1);

namespace App\Tests\Functional;

use App\Market\MarketHistory;
use App\Market\MarketIndex;
use App\Market\MarketRules;
use App\Market\PortMarket;
use App\Movement\Shipping;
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

    /**
     * The merchant units a line holds at this moment (docs/economy.md#merchant-supply), sized from
     * the line in force.
     *
     * @param array{target:int,value:int,flow:int,swing:int} $line
     */
    private function merchant(string $good, array $line, int $tick, int $seconds = 60): int
    {
        $rules = $this->rules();
        $nowMs = 1000 * ($tick * 1800 + $seconds);
        $streams = static::getContainer()->get(Shipping::class)->streams([self::VENICE], $nowMs - $rules->merchantWindowMs())[self::VENICE][$good] ?? [];

        return $rules->merchant($line, $streams, $nowMs);
    }

    /** @param array{target:int,value:int,flow:int,swing:int} $line */
    private static function clamp(array $line, int $units): int
    {
        return max(0, min(2 * $line['target'], $units));
    }

    private function at(int $tick, int $seconds = 60): void
    {
        static::mockTime(new \DateTimeImmutable('@'.($tick * 1800 + $seconds)));
    }

    public function testShiftedReserveCapsEvenOverlappingFreight(): void
    {
        $rules = $this->rules();
        $region = $rules->events()->region(self::VENICE);
        $events = array_filter($rules->events()->between(self::DAY, self::DAY + 48 * 365), static fn (array $e): bool => $e['region'] === $region && 'grain' === $e['commodity'] && $e['targetPercent'] < 0);
        self::assertNotEmpty($events);
        $tick = array_values($events)[0]['start'] + 20;
        $line = $rules->lines(self::VENICE, 1, $tick)['grain'];
        self::assertLessThan($rules->calmLines(self::VENICE, 1)['grain']['target'], $line['target']);
        $streams = static::getContainer()->get(Shipping::class)->streams([self::VENICE], 0);
        foreach ($streams[self::VENICE]['grain'] as $call) {
            if (1 === $call[4] && $call[3] > 72 * 3600000) {
                $peak = 100 * $call[3] - $call[2] + 24 * 3600000;
                self::assertSame(intdiv($line['target'], 5), $rules->merchant($line, array_fill(0, 50, $call), $peak));

                return;
            }
        }
        self::fail('Missing trunk arrival.');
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
        $user = $this->user('Event Trader');
        $this->client->loginUser($user);
        $this->postJson('/api/v1/movement/join', self::JOIN);
        self::assertResponseIsSuccessful();
        $this->client->request('GET', self::BOARD);
        $board = $this->json()['board'];
        $line = $board['lines'][$good];
        self::assertSame($rules->lines(self::VENICE, 1, $tick)[$good], array_intersect_key($line, $calm));
        $cause = $rules->events()->kind($e['kind'])['cause'] ?? self::fail('Missing cause');
        self::assertSame($cause, $line['cause']);
        self::assertGreaterThan($calm['value'], $line['value']);
        self::assertSame($calm['flow'], $line['flow'], 'Recovery speed is kept.');
        $merchant = $this->merchant($good, $line, $tick);
        self::assertSame(self::clamp($line, $rules->advance(self::VENICE, 1, $good, intdiv($calm['target'], 2), $written, $tick) + $merchant), $board['stock'][$good], 'Old line up to the start, the ramp tick by tick, then the event line, plus the merchant units now.');
        // An untouched good sits at its calm target advanced through any event of its own, plus its merchant units.
        foreach ($board['lines'] as $id => $l) {
            if ($id !== $good) {
                self::assertSame(self::clamp($l, $rules->rest(self::VENICE, 1, $id, $tick) + $this->merchant($id, $l, $tick)), $board['stock'][$id], $id);
            }
        }
        self::assertSame([], $board['events']);

        // An order fills at the event line.
        $total = $rules->quote($line, $board['stock'][$good], true, 3);
        self::assertNotNull($total);
        $this->postJson(self::BOARD, ['commodity' => $good, 'units' => 3, 'side' => 'buy', 'maxTotal' => $rules->limit($total, true), 'epoch' => 1, 'commandId' => 'event-buy-order-001']);
        self::assertResponseIsSuccessful();
        self::assertSame($total, $this->json()['receipt']['total']);

        // The row written mid-event keeps the merchant units of that moment, sized from the event
        // line. After the event the balance crosses the ramp down exactly and the calm line's
        // merchant units of the new moment are added.
        $row = $this->db()->fetchAssociative('SELECT units, tick, merchant_flow FROM port_stock WHERE settlement_id = ? AND commodity_id = ?', [self::VENICE, $good]);
        self::assertIsArray($row);
        self::assertSame([$board['stock'][$good] - 3, $tick, $merchant], [(int) $row['units'], (int) $row['tick'], (int) $row['merchant_flow']]);
        $later = $e['end'] + 7;
        $this->at($later);
        $after = static::getContainer()->get(PortMarket::class)->listings(self::VENICE, 1);
        self::assertArrayNotHasKey('cause', $after[$good]['line']);
        $departure = $tick * 1800000;
        static::getContainer()->get(\App\Market\MarketBook::class)->observe($user->getId(), self::VENICE, $departure, 'hail', true, 'Swift');
        $this->client->request('GET', '/api/v1/market-book');
        $entry = $this->json()['entries'][self::VENICE];
        self::assertSame($departure, $entry['observedAt']);
        self::assertSame($cause, $entry['goods'][$good]['cause']);
        $calmNow = $rules->lines(self::VENICE, 1, $later)[$good];
        self::assertSame($calm, $calmNow, 'The event is over.');
        self::assertSame(self::clamp($calm, $rules->advance(self::VENICE, 1, $good, (int) $row['units'] - (int) $row['merchant_flow'], $tick, $later) + $this->merchant($good, $calm, $later)), $after[$good]['stock']);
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
        self::assertSame([], $this->json()['moves']);
        $feed = static::getContainer()->get(\App\Market\MarketMoves::class);
        $moves = array_values(array_filter($feed->present($feed->recent(), null), static fn (array $m): bool => 'event' === $m['kind'] && $m['commodity'] === $e['commodity'] && 1000 * $e['start'] * 1800 === $m['atMs']));
        self::assertCount(1, $moves);
        self::assertSame(100 * $e['valuePercent'], $moves[0]['moveBp']);
        $event = $moves[0]['event'] ?? self::fail('Missing event details.');
        self::assertSame([$e['kind'], $e['region'], 1000 * 1800 * $e['end']], [$event['kind'], $event['region'], $event['endMs']]);
        self::assertNotSame('', $event['regionName']);

        $this->client->request('GET', '/api/v1/markets/events');
        self::assertSame([], $this->json()['events']);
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
        $this->at($e['start'] + 20);
        $history->record();
        $row = $this->db()->fetchAssociative('SELECT tick, buy_minor FROM market_history WHERE settlement_id = ? AND commodity_id = ? AND tick = ?', [self::VENICE, $e['commodity'], $e['start'] + 20]);
        self::assertIsArray($row, 'The event moved the untouched line, so the cron wrote it.');
        $live = iterator_to_array(static::getContainer()->get(PortMarket::class)->publicQuotes([['id' => self::VENICE, 'rank' => 1]], $e['commodity']))[0];
        self::assertSame($live['quote']['buy'], (int) $row['buy_minor']);
        self::assertGreaterThan($live['default']['buy'], $live['quote']['buy'], 'The default is the calm line at rest.');

        $this->client->loginUser($this->user('Chart Reader'));
        $this->client->request('GET', '/api/v1/markets/history/'.$e['commodity'].'?port='.self::VENICE);
        self::assertResponseStatusCodeSame(403);
        $series = $history->series($e['commodity'], self::VENICE);
        self::assertSame([$e['key']], array_column($series['events'], 'key'));
        self::assertSame([1000 * 1800 * $e['start'], 1000 * 1800 * $e['end'], true], [$series['events'][0]['startMs'], $series['events'][0]['endMs'], $series['events'][0]['active']]);
        self::assertSame((int) $row['buy_minor'], array_column($series['points'], 'buy', 'tick')[$e['start'] + 20]);

        $average = $history->series($e['commodity'], null);
        self::assertContains($e['key'], array_column($average['events'], 'key'), 'The map average names events in every region.');
        foreach ($average['events'] as $x) {
            self::assertSame($e['commodity'], $x['commodity']);
        }
    }
}
