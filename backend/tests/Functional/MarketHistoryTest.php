<?php

declare(strict_types=1);

namespace App\Tests\Functional;

use App\Market\MapAverage;
use App\Market\MarketHistory;
use App\Market\MarketMoves;
use App\Market\MarketRules;
use App\Market\PortMarket;
use App\World\WorldMap;
use Psr\Clock\ClockInterface;
use Symfony\Bridge\Doctrine\Middleware\Debug\DebugDataHolder;
use Symfony\Bundle\FrameworkBundle\Console\Application;
use Symfony\Component\Clock\Test\ClockSensitiveTrait;
use Symfony\Component\Console\Tester\CommandTester;
use Symfony\Contracts\Cache\CacheInterface;

final class MarketHistoryTest extends WebCase
{
    use ClockSensitiveTrait;

    private const VENICE = 'gn-3164603';
    private const BURANO = 'gn-3181402';
    private const HISTORY = '/api/v1/markets/history/';

    public function testOnlyMovedOrTradedLinesAreWrittenOncePerTick(): void
    {
        static::mockTime('2026-12-13 12:05:00 UTC');
        $tick = $this->rules()->tick(strtotime('2026-12-13 12:05:00 UTC'));
        // Burano grain priced from a shortage; Venice wine (no lane calls there) touched but back at its default.
        $this->stock(self::BURANO, 'grain', units: 11, tick: $tick, reserve: 27, base: 512);
        $wine = $this->rules()->calmLines(self::VENICE, 1)['wine'];
        self::assertArrayNotHasKey('wine', $this->rules()->trade(self::VENICE)['traffic'] ?? []);
        $this->stock(self::VENICE, 'wine', units: $wine['target'], tick: $tick - 3);
        // Merchant calls are stock (docs/economy.md#merchant-supply): a line a lane serves moves off
        // its default without any trade. Exactly the lines whose public price differs are written.
        $moved = [];
        $map = new MapAverage();
        foreach ($this->market()->publicQuotes($this->ports()) as ['port' => $port, 'commodity' => $id, 'quote' => $quote, 'default' => $default]) {
            // Setting food aside changes the tradable band even when both prices stay flat.
            if ($quote['buy'] !== $default['buy'] || $quote['sell'] !== $default['sell']) {
                $moved[] = $port.'/'.$id;
            }
            $map->add($id, $this->rules()->side($port, $id), ['buy' => $quote['buy'], 'sell' => $quote['sell'], 'defaultBuy' => $default['buy'], 'defaultSell' => $default['sell']]);
        }
        // The map average is balanced between sellers, buyers and the rest (MapAverage).
        foreach ($map->goods() as $id) {
            if ($map->mean($id, 'buy') !== $map->mean($id, 'defaultBuy') || $map->mean($id, 'sell') !== $map->mean($id, 'defaultSell')) {
                $moved[] = MarketHistory::MAP.'/'.$id;
            }
        }
        sort($moved);
        self::assertContains(self::BURANO.'/grain', $moved);
        self::assertNotContains(self::VENICE.'/wine', $moved);
        self::assertGreaterThan(500, \count($moved), 'Lanes move hundreds of lines with no player trading.');

        $sample = $this->history()->record();
        self::assertNotNull($sample);
        self::assertSame($tick, $sample['tick']);
        self::assertGreaterThan(1000, $sample['lines'], 'Every listed line on the map is sampled.');
        self::assertSame(\count($moved), $sample['written']);
        $written = array_map(static fn (array $r): string => $r['settlement_id'].'/'.$r['commodity_id'], $this->rows('settlement_id, commodity_id'));
        sort($written);
        self::assertSame($moved, $written);
        self::assertSame([$tick], array_values(array_unique(array_column($this->rows(), 'tick'))));
        self::assertSame(0, (int) $this->db()->fetchOne('SELECT SUM(bought_units + sold_units) FROM market_history'));
        $listing = $this->market()->listings(self::BURANO, 4)['grain'];
        $quote = $this->rules()->publicQuote($listing['line'], $listing['stock']);
        self::assertSame([$quote['buy'], $quote['sell']], array_map('intval', $this->db()->fetchNumeric(
            "SELECT buy_minor, sell_minor FROM market_history WHERE settlement_id = ? AND commodity_id = 'grain'", [self::BURANO]
        ) ?: []));

        self::assertSame(
            array_map(static fn (string $line): string => $line.'/'.$tick, $moved),
            array_map(static fn (array $r): string => $r[0].'/'.$r[1].'/'.$r[2], $this->db()->fetchAllNumeric("SELECT settlement_id, commodity_id, tick FROM market_history_last ORDER BY CONCAT(settlement_id, '/', commodity_id)")),
            'The latest row of each written line is kept in step.',
        );
        self::assertNull($this->history()->record(), 'A second run in the same tick writes nothing.');
        self::assertCount(\count($moved), $this->rows());
        self::assertSame(1, (int) $this->db()->fetchOne('SELECT COUNT(*) FROM market_history_tick'));
    }

    public function testAnUnchangedLineIsNotRewrittenOnTheNextTick(): void
    {
        $clock = static::mockTime('2026-12-13 12:05:00 UTC');
        $tick = $this->rules()->tick($clock->now()->getTimestamp());
        // Two units short with two recovered per tick: the live price returns to the reserve in one step.
        // Fresh fish: no lane calls at Burano, so only recovery moves it.
        self::assertArrayNotHasKey('fresh-fish', $this->rules()->trade(self::BURANO)['traffic'] ?? []);
        $this->stock(self::BURANO, 'fresh-fish', units: 25, tick: $tick, reserve: 27, base: 512, recovery: 2);
        $this->history()->record();
        $clock->sleep(1800);
        $this->history()->record();
        $clock->sleep(1800 * 10);
        $this->history()->record();
        $burano = $this->db()->fetchFirstColumn("SELECT tick FROM market_history WHERE settlement_id = ? AND commodity_id = 'fresh-fish' ORDER BY tick", [self::BURANO]);
        self::assertSame([$tick, $tick + 1], array_map('intval', $burano), 'Back at the reserve after one step, then nothing new.');
    }

    public function testVolumesComeFromMarketReceiptsSinceThePreviousSample(): void
    {
        $clock = static::mockTime('2026-12-13 12:10:00 UTC');
        $this->client->loginUser($this->user('Grain Factor'));
        $this->postJson('/api/v1/movement/join', ['sceneId' => 'sea:mediterranean', 'hullId' => 'hero-merchant']);
        self::assertResponseIsSuccessful();
        // Live order pricing (#38): orders carry a price limit and the receipt the actual total.
        $this->postJson('/api/v1/markets/'.self::VENICE, ['commodity' => 'grain', 'units' => 5, 'side' => 'buy', 'maxTotal' => 10 ** 6, 'epoch' => 1, 'commandId' => 'history-grain-buy-0001']);
        self::assertResponseIsSuccessful();
        $clock->sleep(600);
        $this->postJson('/api/v1/movement/join', ['sceneId' => 'sea:mediterranean', 'hullId' => 'hero-merchant']);
        $epoch = $this->json()['epoch'] ?? null;
        self::assertIsInt($epoch);
        $this->postJson('/api/v1/markets/'.self::VENICE, ['commodity' => 'grain', 'units' => 3, 'side' => 'sell', 'minTotal' => 0, 'epoch' => $epoch, 'commandId' => 'history-grain-sell-001']);
        self::assertResponseIsSuccessful();
        $stored = array_map(static fn (string $json): array => json_decode($json, true, 8, \JSON_THROW_ON_ERROR), $this->db()->fetchFirstColumn("SELECT response FROM action_receipt WHERE command = 'market' ORDER BY id"));
        self::assertSame([['gn-3164603', 'grain', 'buy', 5, true], ['gn-3164603', 'grain', 'sell', 3, true]], array_map(
            static fn (array $r): array => [$r['settlementId'], $r['commodity'], $r['side'], $r['units'], isset($r['total'], $r['buy' === $r['side'] ? 'maxTotal' : 'minTotal'])],
            $stored,
        ));
        $captain = (int) $this->db()->fetchOne('SELECT id FROM captain');
        $this->receipt($captain, 'buy', 'grain', 2, '2026-12-13 12:20:00', 'transfer');
        // Within the grace before the sample: counted by the next one.
        $this->receipt($captain, 'buy', 'grain', 7, '2026-12-13 12:39:50');

        $clock->sleep(1200);
        $tick = $this->rules()->tick($clock->now()->getTimestamp());
        $this->history()->record();
        self::assertSame([
            ['settlement_id' => MarketHistory::MAP, 'tick' => $tick, 'bought_units' => 5, 'sold_units' => 3],
            ['settlement_id' => self::VENICE, 'tick' => $tick, 'bought_units' => 5, 'sold_units' => 3],
        ], $this->rows('settlement_id, tick, bought_units, sold_units', "commodity_id = 'grain' AND settlement_id IN ('*', 'gn-3164603')"));

        $clock->sleep(1800);
        $this->history()->record();
        self::assertSame([7, 0], array_map('intval', $this->db()->fetchNumeric(
            "SELECT bought_units, sold_units FROM market_history WHERE settlement_id = ? AND commodity_id = 'grain' AND tick = ?", [self::VENICE, $tick + 1]
        ) ?: []));
    }

    public function testCatchSalesCountTowardFreshFishVolumeOnlyOnce(): void
    {
        static::mockTime('2026-12-13 12:40:00 UTC');
        $captain = $this->captain();
        foreach (['fresh-fish' => 3, 'bluefin-tuna' => 4, 'shrieking-eels' => 7] as $id => $units) {
            $this->receipt($captain, 'sell', $id, $units, '2026-12-13 12:30:00');
        }
        $this->receipt($captain, 'haul', 'bluefin-tuna', 4, '2026-12-13 12:10:00', 'fishing');
        $this->history()->record();
        self::assertSame([
            ['settlement_id' => MarketHistory::MAP, 'sold_units' => 14],
            ['settlement_id' => self::VENICE, 'sold_units' => 14],
        ], $this->rows('settlement_id, sold_units', "commodity_id = 'fresh-fish' AND sold_units > 0"));
    }

    public function testASkippedTickChainsTheReceiptWindowAndLeavesNoRows(): void
    {
        $clock = static::mockTime('2026-12-13 12:05:00 UTC');
        $tick = $this->rules()->tick($clock->now()->getTimestamp());
        $captain = $this->captain();
        $this->history()->record();
        $this->receipt($captain, 'buy', 'salt', 4, '2026-12-13 12:40:00');
        $this->receipt($captain, 'sell', 'salt', 6, '2026-12-13 13:10:00');
        $clock->sleep(3600 + 900);
        $sample = $this->history()->record();
        self::assertSame($tick + 2, $sample['tick'] ?? null);
        self::assertSame([$tick, $tick + 2], array_map('intval', $this->db()->fetchFirstColumn('SELECT tick FROM market_history_tick ORDER BY tick')));
        // Merchants move Venice salt every tick; only the sample after the gap carries volume.
        self::assertSame([
            ['tick' => $tick + 2, 'bought_units' => 4, 'sold_units' => 6],
        ], $this->rows('tick, bought_units, sold_units', 'bought_units + sold_units > 0 AND settlement_id = '.$this->db()->quote(self::VENICE)));
        self::assertSame([], $this->rows('tick', 'tick = '.($tick + 1)));
    }

    public function testPruningKeepsEachLinesLatestRowAsItsOpeningPrice(): void
    {
        static::mockTime('2026-12-13 12:05:00 UTC');
        $tick = $this->rules()->tick(strtotime('2026-12-13 12:05:00 UTC'));
        $default = $this->market()->listings(self::VENICE, 1);
        $price = fn (string $id): array => $this->rules()->publicQuote($default[$id]['line'], $default[$id]['stock']);
        foreach ([['salt', $tick - 10], ['salt', $tick - 9], ['grain', $tick - 10], ['grain', $tick - 1]] as [$id, $at]) {
            $this->db()->insert('market_history', ['settlement_id' => self::VENICE, 'commodity_id' => $id, 'tick' => $at, 'buy_minor' => $price($id)['buy'], 'sell_minor' => $price($id)['sell'], 'bought_units' => 1, 'sold_units' => 0]);
        }
        foreach ([['salt', $tick - 9], ['grain', $tick - 1]] as [$id, $at]) {
            $this->db()->insert('market_history_last', ['settlement_id' => self::VENICE, 'commodity_id' => $id, 'tick' => $at, 'buy_minor' => $price($id)['buy'], 'sell_minor' => $price($id)['sell']]);
        }
        $this->db()->insert('market_history_tick', ['tick' => $tick - 10, 'cutoff' => '2026-12-13 07:00:00', 'recorded_at' => '2026-12-13 07:00:00', 'lines_written' => 2, 'rows_pruned' => 0, 'duration_ms' => 1]);

        $sample = $this->history(keep: 3)->record();
        self::assertSame(2, $sample['pruned'] ?? null);
        self::assertSame([['commodity_id' => 'grain', 'tick' => $tick - 1], ['commodity_id' => 'salt', 'tick' => $tick - 9]], $this->rows('commodity_id, tick', 'tick < '.$tick));
        self::assertSame([$tick], array_map('intval', $this->db()->fetchFirstColumn('SELECT tick FROM market_history_tick')));
    }

    public function testHistoryQuotesMatchTheBrowserMapAverages(): void
    {
        static::mockTime('2026-12-15 12:00:00 UTC');
        $parity = json_decode((string) file_get_contents(static::getContainer()->getParameter('app.shared_data_dir').'/economy/market-parity.json'), true, 32, \JSON_THROW_ON_ERROR);
        $map = new MapAverage();
        $lines = 0;
        foreach ($this->market()->publicQuotes($this->ports()) as ['port' => $port, 'commodity' => $good, 'quote' => $quote]) {
            $map->add($good, $this->rules()->side($port, $good), ['mid' => intdiv($quote['buy'] + $quote['sell'], 2)]);
            ++$lines;
        }
        self::assertSame(6923, $lines);
        $averages = [];
        foreach ($map->goods() as $good) {
            $averages[$good] = ['average' => $map->mean($good, 'mid'), 'ports' => $map->ports($good)];
        }
        self::assertEquals($parity['averages'], $averages);
    }

    public function testTheCronRecordsTheSampleAndReportsIt(): void
    {
        static::mockTime('2026-12-13 12:05:00 UTC');
        $this->stock(self::BURANO, 'grain', units: 11, tick: 0, reserve: 27, base: 512);
        $cron = new CommandTester((new Application(self::$kernel ?? self::bootKernel()))->find('app:cron:run'));
        /** @var DebugDataHolder $holder */
        $holder = static::getContainer()->get('doctrine.debug_data_holder');
        $holder->reset();
        $cron->execute([]);
        $cron->assertCommandIsSuccessful();
        $surveys = [];
        foreach ($holder->getData() as $queries) {
            foreach ($queries as $query) {
                if (preg_match('/ FROM port_stock$/', $query['sql'])) {
                    $surveys[] = $query['sql'];
                }
            }
        }
        self::assertCount(1, $surveys, 'Only the history sample reads the whole market.');
        self::assertStringNotContainsString('Market index', $cron->getDisplay());
        self::assertSame(1, preg_match('/Market history: tick \d+, \d+ lines sampled, (\d+) rows written, 0 pruned in \d+ ms\./', $cron->getDisplay(), $written));
        $cron->execute([]);
        self::assertStringContainsString('Market history: this tick is already recorded.', $cron->getDisplay());
        self::assertCount((int) ($written[1] ?? -1), $this->rows());
        self::assertCount(1, $this->rows('tick', "settlement_id = 'gn-3181402' AND commodity_id = 'grain'"));
    }

    public function testThePortSeriesIsBoundedAndEndsWithTheLivePublicPrice(): void
    {
        $clock = static::mockTime('2026-12-13 12:05:00 UTC');
        $tick = $this->rules()->tick($clock->now()->getTimestamp());
        $this->stock(self::BURANO, 'grain', units: 11, tick: $tick, reserve: 27, base: 512);
        $keep = (int) static::getContainer()->getParameter('app.market.history_ticks');
        $rows = [];
        for ($at = $tick - $keep - 4; $at < $tick; ++$at) {
            $rows[] = \sprintf("('%s', 'grain', %d, %d, %d, %d, 0)", self::BURANO, $at, 200 + $at % 7, 180, $at % 2);
        }
        $this->db()->executeStatement('INSERT INTO market_history (settlement_id, commodity_id, tick, buy_minor, sell_minor, bought_units, sold_units) VALUES '.implode(',', $rows));

        $this->client->loginUser($this->user('Chart Reader'));
        $this->client->request('GET', self::HISTORY.'grain?port='.self::BURANO);
        self::assertResponseStatusCodeSame(403);
        self::assertSame('market_fog', $this->errorCode());
        $history = $this->history()->series('grain', self::BURANO);
        self::assertCount($keep - 1, $history['points'], 'Points start at the oldest kept tick; the current tick is the live price.');
        self::assertSame($tick - $keep + 1, $history['from']);
        self::assertSame($tick - $keep + 1, $history['points'][0]['tick']);
        self::assertSame(['buy' => 200 + ($tick - $keep) % 7, 'sell' => 180, 'recorded' => true], $history['opening']);
        self::assertSame(['tick', 'atMs', 'buy', 'sell', 'bought', 'sold'], array_keys($history['points'][0]));
        self::assertSame($this->rules()->tickStartMs($history['points'][0]['tick']), $history['points'][0]['atMs']);
        $listing = $this->market()->listings(self::BURANO, 4)['grain'];
        $board = $this->rules()->publicQuote($listing['line'], $listing['stock']);
        self::assertSame(['tick' => $tick, 'atMs' => 1000 * $clock->now()->getTimestamp(), 'buy' => $board['buy'], 'sell' => $board['sell']], $history['live']);
        self::assertSame(1, $history['ports']);

        /** @var DebugDataHolder $holder */
        $holder = static::getContainer()->get('doctrine.debug_data_holder');
        $clock->sleep(61);
        $holder->reset();
        $this->history()->series('grain', self::BURANO);
        $reads = [];
        foreach ($holder->getData() as $queries) {
            foreach ($queries as $query) {
                $sql = strtolower((string) $query['sql']);
                self::assertStringNotContainsString('for update', $sql);
                if (preg_match('/from (market_history|port_stock)\b/', $sql, $m)) {
                    $reads[] = $m[1];
                }
            }
        }
        self::assertSame(['port_stock', 'market_history', 'market_history'], $reads);
    }

    public function testTheMapAverageStartsAtTheDefaultAverageAndIsCachedForAMinute(): void
    {
        $clock = static::mockTime('2026-12-13 12:05:00 UTC');
        $tick = $this->rules()->tick($clock->now()->getTimestamp());
        $history = $this->history();
        $first = $history->series('grain', null);
        $average = new MapAverage();
        foreach ($this->market()->publicQuotes($this->ports(), 'grain') as $line) {
            $average->add('grain', $this->rules()->side($line['port'], 'grain'), ['default' => $line['default']['buy'], 'live' => $line['quote']['buy']]);
        }
        $count = $average->ports('grain');
        self::assertGreaterThan(100, $count);
        self::assertSame($count, $first['ports']);
        self::assertSame(['buy' => $average->mean('grain', 'default'), 'recorded' => false], array_intersect_key($first['opening'], ['buy' => 1, 'recorded' => 1]));
        self::assertSame([], $first['points']);
        // The live mean includes the merchant calls of the moment (docs/economy.md#merchant-supply).
        self::assertSame($average->mean('grain', 'live'), $first['live']['buy']);

        $this->db()->insert('market_history', ['settlement_id' => MarketHistory::MAP, 'commodity_id' => 'grain', 'tick' => $tick - 1, 'buy_minor' => 1, 'sell_minor' => 1, 'bought_units' => 9, 'sold_units' => 0]);
        self::assertSame($first, $history->series('grain', null), 'Cached within the minute.');
        $clock->sleep(60);
        self::assertSame([$tick - 1], array_column($history->series('grain', null)['points'], 'tick'));
    }

    public function testHistoryCannotRevealGlobalOrUnobservedPrices(): void
    {
        $this->client->loginUser($this->user('Curious Reader'));
        foreach (['grain', 'grain?port=gn-3164603', 'unknown'] as $query) {
            $this->client->request('GET', self::HISTORY.$query);
            self::assertResponseStatusCodeSame(403);
            self::assertSame('market_fog', $this->errorCode());
        }
    }

    private function history(?int $keep = null): MarketHistory
    {
        $c = static::getContainer();
        if (null === $keep) {
            /** @var MarketHistory */
            return $c->get(MarketHistory::class);
        }
        /** @var CacheInterface $cache */
        $cache = $c->get('cache.app');

        return new MarketHistory($this->db(), $this->market(), $this->rules(), $c->get(MarketMoves::class), $c->get(WorldMap::class), $c->get(ClockInterface::class), $cache, $keep);
    }

    private function rules(): MarketRules
    {
        /** @var MarketRules */
        return static::getContainer()->get(MarketRules::class);
    }

    private function market(): PortMarket
    {
        /** @var PortMarket */
        return static::getContainer()->get(PortMarket::class);
    }

    /** @return list<array{id:string,rank:int}> */
    private function ports(): array
    {
        return array_map(static fn (array $s): array => ['id' => $s['id'], 'rank' => $s['rank']], static::getContainer()->get(WorldMap::class)->region()['settlements']);
    }

    private function stock(string $port, string $id, int $units, int $tick, ?int $reserve = null, ?int $base = null, ?int $recovery = null): void
    {
        $this->db()->insert('port_stock', ['settlement_id' => $port, 'commodity_id' => $id, 'units' => $units, 'tick' => $tick, 'reserve_units' => $reserve, 'base_minor' => $base, 'recovery_units' => $recovery]);
    }

    private function captain(): int
    {
        $user = $this->user('Receipt Writer');
        $this->db()->insert('captain', ['user_id' => $user->getId(), 'purse_minor' => 0, 'active_hull' => 'hero-merchant', 'look' => '{}', 'created_at' => '2026-12-13 10:00:00', 'updated_at' => '2026-12-13 10:00:00']);

        return (int) $this->db()->lastInsertId();
    }

    private function receipt(int $captain, string $side, string $commodity, int $units, string $at, string $command = 'market', string $port = self::VENICE): void
    {
        static $n = 0;
        $response = ['settlementId' => $port, 'commodity' => $commodity, 'side' => $side, 'units' => $units, 'kind' => $command];
        $this->db()->insert('action_receipt', [
            'captain_id' => $captain, 'command_id' => 'history-receipt-'.++$n, 'command' => $command, 'request_hash' => str_repeat("\0", 32),
            'response' => json_encode($response, \JSON_THROW_ON_ERROR), 'revision_after' => 1, 'created_at' => $at,
        ]);
    }

    /** @return list<array<string,int|string>> */
    private function rows(string $columns = 'settlement_id, tick', string $where = '1 = 1'): array
    {
        $db = $this->db();

        return array_map(static fn (array $r): array => array_map(static fn ($v) => is_numeric($v) ? (int) $v : $v, $r), $db->fetchAllAssociative(
            "SELECT $columns FROM market_history WHERE $where ORDER BY settlement_id, commodity_id, tick"
        ));
    }
}
