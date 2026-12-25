<?php

declare(strict_types=1);

namespace App\Tests\Functional;

use App\Crisis\Schedule;
use App\Economy\LedgerAudit;
use App\Market\MarketRules;
use App\Migrations\Version20261223230000;
use App\Movement\MovementService;
use App\Tests\ParallelWorkers;
use App\World\WorldMap;
use DAMA\DoctrineTestBundle\PHPUnit\SkipDatabaseRollback;
use Doctrine\DBAL\Schema\Schema;
use Psr\Log\NullLogger;
use Symfony\Component\Clock\Test\ClockSensitiveTrait;

/**
 * The outbreak all captains share (docs/town-crises.md). The test env has no events and no crises
 * (MARKET_EVENTS=0); these tests turn them on for their own kernels.
 *
 * @phpstan-import-type Crisis from Schedule
 */
final class CrisisTest extends WebCase
{
    use ClockSensitiveTrait;

    private const VENICE = 'gn-3164603';
    private const JOIN = ['sceneId' => 'sea:mediterranean', 'hullId' => 'hero-merchant'];
    /** 2026-12-22 in half-hour ticks. */
    private const DAY = 998_832;

    /** @var Crisis */
    private array $crisis;

    protected function setUp(): void
    {
        $_ENV['MARKET_EVENTS'] = $_SERVER['MARKET_EVENTS'] = '1';
        parent::setUp();
        $schedule = static::getContainer()->get(Schedule::class);
        $this->crisis = self::first($schedule);
        $this->at($this->crisis['starts'] - 4);
    }

    /** @return Crisis the first one that begins after the chosen day */
    private static function first(Schedule $schedule): array
    {
        for ($tick = self::DAY; $tick < self::DAY + 2 * $schedule->config['cycleTicks']; ++$tick) {
            $crisis = $schedule->at($tick);
            if (null !== $crisis && $crisis['starts'] >= self::DAY) {
                return $crisis;
            }
        }
        self::fail('No crisis within two cycles.');
    }

    protected function tearDown(): void
    {
        $_ENV['MARKET_EVENTS'] = $_SERVER['MARKET_EVENTS'] = '0';
        parent::tearDown();
    }

    private function at(int $tick, int $seconds = 60): void
    {
        static::mockTime(new \DateTimeImmutable('@'.($tick * 1800 + $seconds)));
    }

    /** A captain with this much grain bought in Venice before the trouble began. */
    private function sailor(string $name, int $grain = 0): int
    {
        $this->client->loginUser($this->user($name));
        $this->postJson('/api/v1/movement/join', self::JOIN);
        self::assertResponseIsSuccessful();
        $captain = (int) $this->db()->fetchOne('SELECT captain_id FROM movement_actor WHERE id = ?', [$this->json()['plan']['actorId']]);
        if ($grain) {
            $this->berth($captain, self::VENICE);
            $this->order(self::VENICE, 'buy', $grain, 'buys-'.strtolower($name).'-0001');
            self::assertResponseIsSuccessful();
        }

        return $captain;
    }

    private function berth(int $captain, string $port): void
    {
        $town = static::getContainer()->get(WorldMap::class)->settlement($port) ?? self::fail();
        $at = MovementService::harbourSpawn($town['harbour'], $town['quay']);
        $now = (int) static::getContainer()->get('clock')->now()->format('Uv');
        $this->db()->executeStatement(
            "UPDATE movement_actor SET town_walk = ?, lease_until_ms = ?, plan_end_ms = ?, plan = JSON_SET(plan, '$.t0', CAST(? AS SIGNED), '$.start.x', CAST(? AS DOUBLE), '$.start.z', CAST(? AS DOUBLE), '$.start.v', 0, '$.legs', JSON_ARRAY(), '$.wind.sea', 'breeze') WHERE captain_id = ?",
            [json_encode(['port' => $port, 'at' => $now], \JSON_THROW_ON_ERROR), $now + 60000, $now + 60000, $now, $at->x, $at->z, $captain],
        );
    }

    private function order(string $port, string $side, int $units, string $command, string $good = 'grain'): void
    {
        $this->postJson('/api/v1/markets/'.$port, ['commandId' => 'crisis-'.$command, 'epoch' => 1, 'commodity' => $good, 'side' => $side, 'units' => $units, ...('buy' === $side ? ['maxTotal' => 90000] : ['minTotal' => 1])]);
    }

    /** @return array<string,mixed> what a poll says of the crisis */
    private function heard(string $held = ''): array
    {
        $this->postJson('/api/v1/movement/sync', ['epoch' => 1, 'have' => '', 'crisis' => $held]);
        self::assertResponseIsSuccessful();

        return $this->json()['crisis'] ?? [];
    }

    /** @return array<string,array<string,mixed>> the live lines at the quay */
    private function lines(): array
    {
        $this->client->request('GET', '/api/v1/markets/'.$this->crisis['port']);
        self::assertResponseIsSuccessful();

        return $this->json()['board']['lines'] ?? self::fail((string) $this->client->getResponse()->getContent());
    }

    /** What the town would post in this half hour without a crisis: a regional event may move it too. */
    private function calm(int $tick, string $good = 'grain'): int
    {
        return static::getContainer()->get(MarketRules::class)->lines($this->crisis['port'], 2, $tick)[$good]['value'];
    }

    private function goal(int $units): void
    {
        $this->db()->update('town_crisis', ['goal' => $units], ['cycle' => $this->crisis['cycle']]);
    }

    private function audit(): void
    {
        self::assertSame([], static::getContainer()->get(LedgerAudit::class)->checkAll());
    }

    public function testEveryoneHearsTheSameAndOnlyOnce(): void
    {
        ['port' => $port, 'cycle' => $cycle] = $this->crisis;
        $this->sailor('Marco');
        self::assertSame(['v' => 'calm'], $this->heard());
        self::assertSame([], $this->heard('calm'));
        $this->postJson('/api/v1/movement/sync', ['epoch' => 1]);
        self::assertArrayNotHasKey('crisis', $this->json(), 'A page from before the crises hears nothing of them.');

        $this->at($this->crisis['starts'] - 4, 90);
        $this->db()->executeStatement('UPDATE movement_actor SET lease_until_ms = ?', [($this->crisis['starts'] + 1) * 1_800_000]);
        $this->at($this->crisis['starts']);
        $news = $this->heard();
        self::assertSame(
            ['v' => $cycle.'.warning.0.0', 'id' => $cycle, 'kind' => 'fever', 'port' => $port, 'stage' => 'warning', 'untilMs' => $this->crisis['peak'] * 1_800_000, 'goal' => 180, 'got' => 0, 'fleets' => 0, 'yours' => 0],
            $news,
        );
        self::assertSame([], $this->heard($news['v']));
        $this->postJson('/api/v1/movement/sync', ['epoch' => 1, 'crisis' => ['x']]);
        self::assertResponseStatusCodeSame(422);
    }

    public function testAWarningKeepsTheFoodAndTheFeverPaysAndCounts(): void
    {
        ['port' => $port, 'cycle' => $cycle, 'peak' => $peak] = $this->crisis;
        $captain = $this->sailor('Marco', 60);
        $this->berth($captain, $port);
        self::assertSame($this->calm($this->crisis['starts'] - 4), $this->lines()['grain']['value']);

        $this->at($this->crisis['starts']);
        $this->berth($captain, $port);
        $this->order($port, 'buy', 1, 'warned-buy-0001');
        self::assertSame('The town keeps this for its own people. None is for sale.', $this->json()['error']['message']);
        $this->order($port, 'sell', 5, 'warned-sell-0001');
        self::assertResponseIsSuccessful();
        self::assertArrayNotHasKey('crisis', $this->json(), 'A sale before the fever is an ordinary sale.');

        $this->at($peak);
        $this->berth($captain, $port);
        $line = $this->lines()['grain'];
        self::assertSame(intdiv($this->calm($peak) * 125, 100), $line['value']);
        self::assertStringStartsWith('Fever in town.', $line['cause']);
        $this->order($port, 'buy', 1, 'fever-buy-00001');
        self::assertSame('price_changed', $this->errorCode());
        $this->order($port, 'sell', 9, 'fever-sell-0001');
        self::assertResponseIsSuccessful();
        self::assertSame([9, 9, 1, 180], [$this->json()['crisis']['got'], $this->json()['crisis']['yours'], $this->json()['crisis']['fleets'], $this->json()['crisis']['goal']]);
        self::assertArrayNotHasKey('story', $this->json(), 'Nine units earn no thanks.');
        $first = $this->client->getResponse()->getContent();
        $this->order($port, 'sell', 9, 'fever-sell-0001');
        self::assertResponseIsSuccessful();
        self::assertArrayNotHasKey('story', $this->json());
        self::assertSame(9, (int) $this->db()->fetchOne('SELECT delivered FROM town_crisis WHERE cycle = ?', [$cycle]), 'A repeated order counts once: '.$first);
        $this->order($port, 'sell', 1, 'fever-sell-0002');
        self::assertSame([['town-crisis', 'helped', 0, ($peak * 1800 + 60) * 1000, $port]], $this->json()['story']['done']);
        $this->order($port, 'sell', 20, 'fever-sell-0003');
        self::assertArrayNotHasKey('story', $this->json(), 'The thanks come once.');
        self::assertSame(30, $this->json()['crisis']['yours']);
        $this->audit();
        $this->db()->executeStatement('UPDATE town_crisis SET delivered = 29 WHERE cycle = ?', [$cycle]);
        self::assertNotSame([], static::getContainer()->get(LedgerAudit::class)->crises());
        $this->db()->executeStatement('UPDATE town_crisis SET delivered = 30 WHERE cycle = ?', [$cycle]);
        $this->db()->executeStatement('UPDATE town_crisis_help SET units = 12 WHERE cycle = ?', [$cycle]);
        self::assertNotSame([], static::getContainer()->get(LedgerAudit::class)->crises());
    }

    public function testTheGoalBringsReliefWithTheNextHalfHourForEverybody(): void
    {
        ['port' => $port, 'peak' => $peak, 'after' => $after] = $this->crisis;
        $captain = $this->sailor('Marco', 60);
        $this->berth($captain, $port);
        $own = static::getContainer()->get(MarketRules::class)->trade($port)['export'];
        $this->at($peak);
        $this->berth($captain, $port);
        $this->heard();
        $this->goal(40);
        $this->order($port, 'sell', 40, 'relief-sell-001');
        self::assertSame(['peak', true, ($peak + 1) * 1_800_000], [$this->json()['crisis']['stage'], $this->json()['crisis']['met'], $this->json()['crisis']['untilMs']], 'The clock now counts to the relief.');
        self::assertSame(intdiv($this->calm($peak) * 125, 100), $this->lines()['grain']['value'], 'No price moves within a half hour.');

        $this->at($peak + 1);
        $this->berth($captain, $port);
        self::assertSame(['better', $this->crisis['ends'] * 1_800_000], [$this->heard()['stage'], $this->heard()['untilMs']]);
        $lines = $this->lines();
        self::assertSame($this->calm($peak + 1), $lines['grain']['value']);
        self::assertArrayNotHasKey('residentReserve', $lines['grain']);
        self::assertSame(intdiv($this->calm($peak + 1, $own) * 90, 100), $lines[$own]['value']);
        // A ship that was on her way still counts, at the ordinary price.
        $late = $this->sailor('Lucia');
        $this->berth($late, self::VENICE);
        $this->order(self::VENICE, 'buy', 12, 'late-buys-00001');
        $this->berth($late, $port);
        $this->order($port, 'sell', 12, 'late-sells-0001');
        self::assertSame([52, 12, 2, 'better'], [$this->json()['crisis']['got'], $this->json()['crisis']['yours'], $this->json()['crisis']['fleets'], $this->json()['crisis']['stage']]);
        self::assertCount(1, $this->json()['story']['done']);
        $this->at($after);
        self::assertSame($peak, (int) $this->db()->fetchOne('SELECT met_tick FROM town_crisis'));
        $this->audit();
    }

    public function testATownNobodyHelpsStaysShortAndDearAndThenRecovers(): void
    {
        ['port' => $port, 'after' => $after, 'ends' => $ends] = $this->crisis;
        $own = static::getContainer()->get(MarketRules::class)->trade($port)['export'];
        $captain = $this->sailor('Marco', 20);
        $this->berth($captain, $port);
        $purse = $this->db()->fetchAssociative('SELECT purse_minor, revision FROM captain WHERE id = ?', [$captain]);

        $this->at($after);
        $this->berth($captain, $port);
        self::assertSame('worse', $this->heard()['stage']);
        $lines = $this->lines();
        self::assertSame(intdiv($this->calm($after, $own) * 110, 100), $lines[$own]['value']);
        self::assertSame($this->calm($after), $lines['grain']['value']);
        self::assertSame(2 * $lines['grain']['target'], $lines['grain']['residentReserve']);
        self::assertSame($purse, $this->db()->fetchAssociative('SELECT purse_minor, revision FROM captain WHERE id = ?', [$captain]), 'Ignoring it costs a captain nothing.');
        self::assertSame([], $this->db()->fetchFirstColumn('SELECT reputation FROM fleet_standing WHERE reputation <> 0'));
        $this->order($port, 'sell', 5, 'too-late-sell-1');
        self::assertResponseIsSuccessful();
        self::assertArrayNotHasKey('crisis', $this->json());

        $this->at($ends);
        $this->berth($captain, $port);
        self::assertSame(['v' => 'calm'], $this->heard());
        self::assertSame($this->calm($ends, $own), $this->lines()[$own]['value']);
        $this->audit();
    }

    #[SkipDatabaseRollback]
    public function testCaptainsAtTheSameMomentReachTheGoalOnce(): void
    {
        ['port' => $port, 'cycle' => $cycle, 'peak' => $peak] = $this->crisis;
        $captains = [];
        try {
            foreach (['Marco', 'Lucia', 'Pietro'] as $name) {
                $captains[$name] = $this->sailor($name, 45);
            }
            $this->at($peak);
            $jobs = [];
            foreach ($captains as $name => $captain) {
                $this->berth($captain, $port);
                $user = (string) $this->db()->fetchOne('SELECT user_id FROM captain WHERE id = ?', [$captain]);
                $jobs[] = [$user, (string) $captain, '@'.($peak * 1800 + 60), 'crisis-parallel-'.strtolower($name), $port, '20'];
            }
            // The same order from two tabs of one captain.
            $jobs[] = $jobs[0];
            $answers = ParallelWorkers::run('crisis-worker.php', $jobs);
            self::assertSame(array_fill(0, 4, 'sold 20 for '.$cycle), array_map(trim(...), $answers));
            self::assertSame(['delivered' => 60, 'fleets' => 3, 'met_tick' => null], $this->db()->fetchAssociative('SELECT delivered, fleets, met_tick FROM town_crisis WHERE cycle = ?', [$cycle]));
            self::assertSame([20, 20, 20], array_map(intval(...), $this->db()->fetchFirstColumn('SELECT units FROM town_crisis_help WHERE cycle = ?', [$cycle])));
            self::assertSame(3, (int) $this->db()->fetchOne("SELECT COUNT(*) FROM captain_story WHERE done LIKE '%town-crisis%'"));
            $this->audit();

            $this->goal(100);
            foreach (array_slice($jobs, 0, 3) as $i => $job) {
                $jobs[$i][3] = 'crisis-crossing-000'.$i;
            }
            ParallelWorkers::run('crisis-worker.php', $jobs);
            self::assertSame(['delivered' => 120, 'fleets' => 3, 'met_tick' => $peak], $this->db()->fetchAssociative('SELECT delivered, fleets, met_tick FROM town_crisis WHERE cycle = ?', [$cycle]));
            $this->audit();

            $this->db()->executeStatement('DELETE FROM user_account WHERE id = (SELECT user_id FROM captain WHERE id = ?)', [array_pop($captains)]);
            self::assertSame([120, 2], [(int) $this->db()->fetchOne('SELECT delivered FROM town_crisis'), (int) $this->db()->fetchOne('SELECT COUNT(*) FROM town_crisis_help')], 'What a deleted account brought stays in the common count.');
            $this->audit();
        } finally {
            foreach (['marco', 'lucia', 'pietro'] as $name) {
                $this->db()->executeStatement('DELETE FROM user_account WHERE email = ?', [$name.'@example.test']);
            }
            foreach (['town_crisis', 'port_stock', 'market_stock_change'] as $table) {
                $this->db()->executeStatement('DELETE FROM '.$table);
            }
            $this->db()->executeStatement("DELETE FROM audit_event WHERE type = 'market.activity'");
        }
    }

    #[SkipDatabaseRollback]
    public function testTheMigrationGoesDownAndUp(): void
    {
        $db = $this->db();
        $schema = $db->createSchemaManager();
        $tables = $schema->listTableNames();
        $run = static function (string $way) use ($db): void {
            $migration = new Version20261223230000($db, new NullLogger());
            $migration->$way(new Schema());
            foreach ($migration->getSql() as $query) {
                $db->executeStatement($query->getStatement());
            }
        };
        try {
            $run('down');
            self::assertEqualsCanonicalizing(array_values(array_diff($tables, ['town_crisis', 'town_crisis_help'])), $schema->listTableNames());
        } finally {
            $run('up');
        }
        self::assertEqualsCanonicalizing($tables, $schema->listTableNames());
    }

    public function testACountMadeAgainInTheSameCrisisStillAddsUp(): void
    {
        ['port' => $port, 'cycle' => $cycle, 'peak' => $peak] = $this->crisis;
        $captain = $this->sailor('Marco', 40);
        $this->at($peak);
        $this->berth($captain, $port);
        $this->heard();
        $this->order($port, 'sell', 12, 'before-drop-0001');
        self::assertSame(12, $this->json()['crisis']['got']);
        // What dropping and making the tables again leaves of them.
        $this->db()->executeStatement('DELETE FROM town_crisis');
        $this->audit();
        self::assertSame([0, 0], [$this->heard()['got'], $this->heard()['yours']]);
        $this->order($port, 'sell', 5, 'after-drop-00001');
        self::assertSame([5, 5, 1], [$this->json()['crisis']['got'], $this->json()['crisis']['yours'], $this->json()['crisis']['fleets']]);
        $this->audit();
        $this->db()->executeStatement('UPDATE town_crisis_help SET units = 4 WHERE cycle = ?', [$cycle]);
        self::assertNotSame([], static::getContainer()->get(LedgerAudit::class)->crises(), 'Later sales are still held against it.');
    }
}
