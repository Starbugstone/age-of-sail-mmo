<?php

declare(strict_types=1);

namespace App\Tests\Functional;

use App\Audit\AuditLog;
use App\Market\FoodStores;
use App\Market\MarketBook;
use App\Market\MarketRules;
use App\Market\PortMarket;
use App\Market\SupplyWeather;
use App\Market\Tavern;
use App\Movement\Shipping;
use App\Weather\WeatherRegions;
use App\Weather\WeatherStore;
use App\World\WorldMap;
use Psr\Clock\ClockInterface;
use Symfony\Bridge\Doctrine\Middleware\Debug\DebugDataHolder;
use Symfony\Component\Clock\Test\ClockSensitiveTrait;

final class FoodMarketTest extends WebCase
{
    use ClockSensitiveTrait;
    private const PORT = 'gn-3164603';

    public function testWeatherIsReadOnlyWhenFoodMayNeedAdvancing(): void
    {
        $clock = static::mockTime('2026-12-13 12:00:00 UTC');
        $now = $clock->now()->getTimestamp() * 1000;
        $market = static::getContainer()->get(PortMarket::class);
        $rules = static::getContainer()->get(MarketRules::class);
        $tick = $rules->tick(intdiv($now, 1000));
        /** @var DebugDataHolder $holder */
        $holder = static::getContainer()->get('doctrine.debug_data_holder');
        $queries = static function () use ($holder): int {
            $count = 0;
            foreach ($holder->getData() as $group) {
                foreach ($group as $query) {
                    $count += (int) str_contains($query['sql'], 'FROM weather_snapshot');
                }
            }
            $holder->reset();

            return $count;
        };
        $holder->reset();
        $market->product('wine', [self::PORT => 1]);
        self::assertSame(0, $queries());
        foreach (FoodStores::IDS as $good) {
            $market->listings(self::PORT, 1, $now);
            self::assertSame(1, $queries(), 'Missing or partial food rows need the departure history.');
            $this->db()->insert('port_stock', ['settlement_id' => self::PORT, 'commodity_id' => $good, 'tick' => $tick, 'units' => 17]);
        }

        $reference = $market->listings(self::PORT, 1, $now, historical: true);
        self::assertSame(1, $queries());
        self::assertSame($reference, $market->listings(self::PORT, 1, $now));
        self::assertSame($reference['grain'], $market->product('grain', [self::PORT => 1])[self::PORT]);
        $quotes = iterator_to_array($market->publicQuotes([['id' => self::PORT, 'rank' => 1]]));
        foreach ($quotes as $quote) {
            $item = $reference[$quote['commodity']];
            self::assertSame($rules->publicQuote($item['line'], $item['stock']), $quote['quote']);
        }
        self::assertSame(0, $queries());
        foreach ([-1, 1] as $delta) {
            $this->db()->update('port_stock', ['tick' => $tick + $delta], ['settlement_id' => self::PORT, 'commodity_id' => 'salted-fish']);
            $market->product('grain', [self::PORT => 1]);
            self::assertSame(1, $queries(), 'Every listed sibling must match the target tick.');
        }
    }

    public function testFishingDeparturesUsePublishedLocalWeather(): void
    {
        $container = static::getContainer();
        $town = $container->get(WorldMap::class)->settlement(self::PORT);
        self::assertNotNull($town);
        $at = $town['harbour'];
        $cell = $container->get(WeatherRegions::class)->catalogue()->regionForScene('sea:mediterranean', $at['x'], $at['z']);
        $heading = rad2deg(atan2($town['quay']['x'] - $at['x'], $town['quay']['z'] - $at['z']));
        $store = $container->get(WeatherStore::class);
        $first = 998501 * 1800000;
        foreach (['storm', 'rough', 'breeze', 'storm'] as $i => $state) {
            $ms = $first + $i * 1800000;
            $store->publish(['provider' => 'fixture', 'startedAtMs' => $ms, 'nextRefreshDueMs' => $ms + 1800000, 'fresh' => 1, 'stale' => 0, 'fallback' => 0, 'error' => null], $ms, [[
                'region_id' => $cell, 'observed_at_ms' => $ms, 'fetched_at_ms' => $ms, 'wind_from_deg' => fmod($heading + (2 === $i ? 540 : 360), 360.0),
                'wind_speed_ms' => 14.0, 'gust_ms' => null, 'sea_state' => $state, 'cloud_cover' => null, 'precipitation_mm' => null, 'source' => 'fixture', 'stale' => 3 === $i,
            ]]);
        }
        $pace = $container->get(SupplyWeather::class)->departures([self::PORT], $first + 5400000)[self::PORT];
        self::assertSame(100, $pace($first - 1));
        self::assertSame(0, $pace($first));
        self::assertSame(0, $pace($first + 1800000));
        self::assertSame(110, $pace($first + 3600000));
        self::assertSame(100, $pace($first + 5400000));
    }

    public function testAnEarlyWarningPrecedesFamineAndNeverGrantsAPrice(): void
    {
        $container = static::getContainer();
        $dir = __DIR__.'/../../../shared/data';
        $clock = $container->get(ClockInterface::class);
        $rules = new MarketRules($dir);
        $market = new PortMarket($this->db(), $rules, $container->get(Shipping::class), $clock, $container->get(AuditLog::class));
        $tavern = new Tavern($dir, $container->get(MarketBook::class), $container->get(WorldMap::class), $clock, $rules, $market);
        $early = $tavern->foodReports(self::PORT, $rules->tickStartMs(999020));
        self::assertContains('warning', array_column($early, 'severity'));
        $now = $rules->tickStartMs(999050);
        $news = $tavern->foodReports(self::PORT, $now);
        self::assertSame(['port' => 'gn-3189587', 'observedAt' => $now, 'source' => 'harbour', 'severity' => 'severe'], $news[0]);
        self::assertSame(['port' => 'gn-3174742', 'observedAt' => $now, 'source' => 'tavern'], $news[1]);
    }

    public function testAnUntouchedMarketPostsARealShortageAndRepricesAfterRelief(): void
    {
        $container = static::getContainer();
        $rules = new MarketRules(__DIR__.'/../../../shared/data');
        $market = new PortMarket($this->db(), $rules, $container->get(Shipping::class), $container->get(ClockInterface::class), $container->get(AuditLog::class));
        $port = 'gn-2504581';
        $before = $market->listings($port, 3, $rules->tickStartMs(998557))['fresh-fish'];
        self::assertSame('Food carts are late', $before['line']['cause'] ?? null);
        $fish = $market->listings($port, 3, $rules->tickStartMs(998630))['fresh-fish'];
        self::assertSame(11, $fish['stock']);
        self::assertSame('Famished', $fish['line']['cause'] ?? null);
        self::assertSame(237, $rules->unit($fish['line'], $fish['stock'], false));
        self::assertSame(2435, $rules->quote($fish['line'], $fish['stock'], false, 12));
        self::assertSame(178, $rules->unit($fish['line'], $fish['stock'] + 12, false));
        $after = $market->listings($port, 3, $rules->tickStartMs(998666))['fresh-fish'];
        self::assertArrayNotHasKey('cause', $after['line']);
        self::assertSame($before['stock'], $after['stock']);
        self::assertSame(0, (int) $this->db()->fetchOne('SELECT COUNT(*) FROM port_stock'));
    }

    public function testRivalDeliveryRequotesTheWholeGroupAndPreservesTheOldBook(): void
    {
        $clock = static::mockTime('2026-12-13 12:00:00 UTC');
        $first = $this->user('Grain seller');
        $second = $this->user('Fish seller');
        foreach ([$first, $second] as $i => $user) {
            $this->client->loginUser($user);
            $this->postJson('/api/v1/movement/join', ['sceneId' => 'sea:mediterranean', 'hullId' => 'hero-merchant']);
            $captain = $this->db()->fetchOne('SELECT id FROM captain WHERE user_id = ?', [$user->getId()]);
            $this->db()->insert('captain_cargo', ['captain_id' => $captain, 'store' => 'hold', 'commodity_id' => $i ? 'fresh-fish' : 'grain', 'units' => 25]);
        }
        $admin = $this->user('Market overseer', true);
        $port = ['id' => self::PORT, 'rank' => 1];
        $market = static::getContainer()->get(PortMarket::class);
        $rules = static::getContainer()->get(MarketRules::class);
        foreach (FoodStores::IDS as $good) {
            $old = $market->listings(self::PORT, 1)[$good];
            $market->adjust($admin, $port, $good, $old['revision'], $old['stock'], 0, 100, 200, 0, false);
        }
        $clock->sleep(1);
        $at = (int) $clock->now()->format('Uv');
        $before = $market->listings(self::PORT, 1);
        $fish = $before['fresh-fish'];
        self::assertSame('Famished', $fish['line']['cause'] ?? null);
        self::assertSame($fish, $market->product('fresh-fish', [self::PORT => 1])[self::PORT]);
        $sale = ['commodity' => 'fresh-fish', 'units' => 5, 'side' => 'sell', 'epoch' => 1, 'commandId' => 'fish-delivery-late-001', 'minTotal' => $rules->quote($fish['line'], $fish['stock'], false, 5)];
        $clock->sleep(1);
        $this->client->loginUser($first);
        $grain = [...$sale, 'commodity' => 'grain', 'units' => 25, 'minTotal' => 1, 'commandId' => 'grain-delivery-001'];
        $this->postJson('/api/v1/markets/'.self::PORT, $grain);
        self::assertResponseIsSuccessful();
        $receipt = $this->json()['receipt'];
        $after = $market->listings(self::PORT, 1);
        self::assertSame(25, $after['grain']['stock']);
        $relief = static fn () => static::getContainer()->get(\App\Market\PortNews::class)->issue(self::PORT, (int) $first->getId(), (int) $clock->now()->format('Uv'))['relief'];
        $news = [['port' => self::PORT, 'good' => 'grain', 'observedAt' => (int) $clock->now()->format('Uv')]];
        self::assertSame($news, $relief());
        $clock->sleep(1);
        self::assertArrayNotHasKey('cause', $after['fresh-fish']['line']);
        foreach (FoodStores::IDS as $id) {
            self::assertSame($before[$id]['revision'] + 1, $after[$id]['revision']);
        }
        $this->postJson('/api/v1/markets/'.self::PORT, $grain);
        self::assertSame($receipt, $this->json()['receipt']);
        self::assertSame($news, $relief());
        $this->client->loginUser($second);
        $this->postJson('/api/v1/markets/'.self::PORT, $sale);
        self::assertSame('price_changed', $this->errorCode());
        self::assertSame($after, $market->listings(self::PORT, 1));
        self::assertSame($before, $market->listings(self::PORT, 1, $at, true));
        $book = static::getContainer()->get(MarketBook::class);
        $account = (int) $admin->getId();
        $book->observe($account, self::PORT, $at, historical: true);
        $note = $book->entries($account, self::PORT)[self::PORT]['snapshot']['fresh-fish'];
        self::assertSame('Famished', $note['quote']['cause'] ?? null);
        self::assertSame($fish['line'], $note['listing']['line']);
        self::assertTrue($book->publicEntries($account, self::PORT)[self::PORT]['severeFood']);
        $this->expectException(\DomainException::class);
        $market->adjust($admin, $port, 'fresh-fish', $fish['revision'], $fish['stock'], 5, 100, 200, 0, false);
    }

    public function testCompetingFoodOrderWaitsOnFirstFoodLock(): void
    {
        $db = $this->db();
        $db->beginTransaction();
        try {
            static::getContainer()->get(PortMarket::class)->lock(self::PORT, 1, 'grain');
            $worker = <<<'WORKER'
                require 'tests/bootstrap.php';
                $kernel = new App\Kernel('test', true);
                $kernel->boot();
                $container = $kernel->getContainer()->get('test.service_container');
                $db = $container->get('doctrine.dbal.default_connection');
                $db->beginTransaction();
                echo $db->fetchOne('SELECT CONNECTION_ID()'), "\n";
                try {
                    $container->get(App\Market\PortMarket::class)->lock('gn-3164603', 1, 'salted-fish');
                } finally {
                    $db->rollBack();
                }
                WORKER;
            $process = proc_open([PHP_BINARY, '-r', $worker], [1 => ['pipe', 'w']], $pipes);
            self::assertIsResource($process);
            try {
                $connection = (int) fgets($pipes[1]);
                $until = microtime(true) + 2;
                do {
                    $sql = (string) $db->fetchOne('SELECT INFO FROM information_schema.PROCESSLIST WHERE ID = ?', [$connection]);
                    if (str_contains($sql, 'port_stock')) {
                        break;
                    }
                    usleep(1000);
                } while (microtime(true) < $until);
                self::assertStringContainsString('fresh-fish', $sql);
            } finally {
                $db->rollBack();
                fclose($pipes[1]);
                proc_close($process);
            }
        } finally {
            if ($db->getTransactionNestingLevel() > 1) {
                $db->rollBack();
            }
        }
    }
}
