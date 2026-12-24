<?php

declare(strict_types=1);

namespace App\Tests\Functional;

use App\Captain\CaptainRoster;
use App\Economy\LedgerAudit;
use App\Log\Logbook;
use App\Log\LogRules;
use App\Market\OutpostRules;
use App\Migrations\Version20261223090000;
use App\Migrations\Version20261224100000;
use App\Movement\Json;
use App\Movement\MovementData;
use App\Movement\MovementService;
use App\Movement\Shipping;
use App\Tests\ParallelWorkers;
use App\World\WorldMap;
use DAMA\DoctrineTestBundle\PHPUnit\SkipDatabaseRollback;
use Doctrine\DBAL\Schema\Schema;
use Psr\Log\NullLogger;
use Symfony\Component\Clock\Test\ClockSensitiveTrait;

/** The captain's log (docs/captains-log.md): written by the server from what it saw happen. */
final class CaptainLogTest extends WebCase
{
    use ClockSensitiveTrait;

    private const API = '/api/v1/captain/log';
    private const JOIN = ['sceneId' => 'sea:mediterranean', 'hullId' => 'hero-merchant'];
    private const VENICE = 'gn-3164603';
    private const NOON = '2026-12-22 12:10:00 UTC';
    private const BUY = ['commandId' => 'log-grain-buy-0001', 'epoch' => 1, 'commodity' => 'grain', 'side' => 'buy', 'units' => 40, 'maxTotal' => 20000];

    protected function setUp(): void
    {
        parent::setUp();
        static::mockTime(self::NOON);
    }

    /** Signs in, puts to sea off Venice and answers with the captain. */
    private function sailor(string $name): int
    {
        $this->client->loginUser($this->user($name));
        $this->postJson('/api/v1/movement/join', self::JOIN);
        self::assertResponseIsSuccessful();

        return (int) $this->db()->fetchOne('SELECT captain_id FROM movement_actor WHERE id = ?', [$this->json()['plan']['actorId']]);
    }

    /** Moves the ship, lying still, and keeps its lease running at the mocked time. */
    private function place(int $captain, float $x, float $z): void
    {
        $now = (int) static::getContainer()->get('clock')->now()->format('Uv');
        $this->db()->executeStatement(
            "UPDATE movement_actor SET town_walk = NULL, lease_until_ms = ?, plan_end_ms = ?, plan = JSON_SET(plan, '$.t0', CAST(? AS SIGNED), '$.start.x', CAST(? AS DOUBLE), '$.start.z', CAST(? AS DOUBLE), '$.legs', JSON_ARRAY(), '$.wind.sea', 'breeze') WHERE captain_id = ?",
            [$now + 60000, $now + 60000, $now, $x, $z, $captain],
        );
    }

    /**
     * Twenty seconds under full sail, by the order any browser sends.
     *
     * @param array<string,string> $tab
     */
    private function makeSail(array $tab = []): void
    {
        $this->postJson('/api/v1/movement/intent', ['epoch' => 1, 'seq' => 1, 'headingDeg' => 90, 'sails' => 'full', 'rowing' => false], $tab);
        self::assertResponseIsSuccessful();
        static::mockTime('2026-12-22 12:10:20 UTC');
    }

    /** @return list<string> the whole log as "kind:id" */
    private function log(): array
    {
        $this->client->request('GET', self::API);
        self::assertResponseIsSuccessful();

        return self::entries($this->json());
    }

    /** @return list<string> what a poll adds when the page asks the server's lookout to report */
    private function look(): array
    {
        // As the game polls: the answer comes in parts, and the news travels beside them.
        $this->postJson('/api/v1/movement/sync', ['epoch' => 1, 'have' => '', 'look' => true]);
        self::assertResponseIsSuccessful();
        self::assertArrayHasKey('parts', $this->json());

        return $this->news();
    }

    /** @return list<string> what the last answer says is new in the log */
    private function news(): array
    {
        return self::entries($this->json()['log'] ?? ['entries' => []]);
    }

    /**
     * @param array<string,mixed> $page
     *
     * @return list<string>
     */
    private static function entries(array $page): array
    {
        return array_map(static function (mixed $row): string {
            [$kind, $id] = array_values(Json::arr($row));

            return Json::str($kind).':'.Json::str($id);
        }, array_values(Json::arr($page['entries'])));
    }

    /**
     * @param list<string> $expected
     * @param list<string> $actual
     */
    private static function assertWrites(array $expected, array $actual): void
    {
        self::assertEqualsCanonicalizing($expected, $actual);
    }

    public function testTheFirstDaysOfACaptainAreWrittenDownOnce(): void
    {
        $captain = $this->sailor('Marco');
        self::assertSame([], $this->log());
        $this->place($captain, 219300, -55660);
        self::assertSame([], $this->look(), 'A ship lying in open water has done nothing yet.');
        self::assertArrayNotHasKey('log', $this->json());
        $venice = static::getContainer()->get(WorldMap::class)->settlement(self::VENICE) ?? self::fail();
        $berth = MovementService::harbourSpawn($venice['harbour'], $venice['quay']);
        $this->place($captain, $berth->x, $berth->z);
        self::assertContains('landmark:'.self::VENICE, $this->look());
        $version = $this->json()['log']['version'];
        $dock = function (): void {
            $this->postJson('/api/v1/movement/dock/'.self::VENICE, ['epoch' => 1]);
            self::assertResponseIsSuccessful();
        };
        $dock();
        self::assertWrites(['port:'.self::VENICE, 'goal:first-dock'], $this->news());
        self::assertSame($version + 1, $this->json()['log']['version']);
        self::assertSame(self::VENICE, $this->json()['log']['entries'][0][3]);
        $dock();
        self::assertArrayNotHasKey('log', $this->json(), 'Docking again is no news.');
        $this->place($captain, 219300, -55660);
        $this->makeSail();
        self::assertSame(['goal:first-sail'], $this->look());
        self::assertSame([], $this->look());

        // The whole log once, and then only its version.
        $all = $this->log();
        self::assertContains('goal:first-sail', $all);
        self::assertSame($version + 2, $this->json()['version']);
        $this->client->request('GET', self::API.'?version='.($version + 2));
        self::assertSame(['version' => $version + 2], $this->json());
        $this->client->request('GET', self::API.'?version=1');
        self::assertSame($all, self::entries($this->json()));
    }

    public function testAPollThatAsksForNothingTouchesNoLog(): void
    {
        $captain = $this->sailor('Marco');
        $this->log();
        $venice = static::getContainer()->get(WorldMap::class)->settlement(self::VENICE) ?? self::fail();
        $berth = MovementService::harbourSpawn($venice['harbour'], $venice['quay']);
        $this->place($captain, $berth->x, $berth->z);
        $this->postJson('/api/v1/movement/sync', ['epoch' => 1]);
        self::assertResponseIsSuccessful();
        self::assertArrayNotHasKey('log', $this->json());
        self::assertSame([], $this->log());
    }

    public function testASaleCountsItsRealProfitAndProvisionsSupplyAnOutpost(): void
    {
        $captain = $this->sailor('Marco');
        $this->log();
        $this->postJson('/api/v1/movement/dock/'.self::VENICE, ['epoch' => 1]);
        $market = '/api/v1/markets/'.self::VENICE;
        $this->postJson($market, self::BUY);
        self::assertResponseIsSuccessful();
        self::assertArrayNotHasKey('log', $this->json(), 'Buying is no deed.');

        $loss = ['commandId' => 'log-grain-sell-001', 'side' => 'sell', 'units' => 5, 'minTotal' => 1] + self::BUY;
        unset($loss['maxTotal']);
        $this->postJson($market, $loss);
        self::assertResponseIsSuccessful();
        self::assertLessThan(0, $this->json()['receipt']['profit'], 'Selling back at once costs the spread.');
        self::assertSame(['good:grain'], $this->news());
        self::assertArrayNotHasKey('profitable', $this->json()['log']['counters']);

        $fort = static::getContainer()->get(OutpostRules::class)->find('sant-andrea')['approach'] ?? self::fail();
        $this->place($captain, $fort['x'], $fort['z']);
        $sale = ['commandId' => 'log-fort-sale-0001', 'commodity' => 'grain', 'units' => 10, 'epoch' => 1, 'minTotal' => 1];
        $this->postJson('/api/v1/outposts/sant-andrea', $sale);
        self::assertResponseIsSuccessful();
        $profit = $this->json()['receipt']['profit'];
        self::assertGreaterThan(0, $profit);
        self::assertWrites(['outpost:sant-andrea', 'goal:first-outpost', 'goal:first-profit'], $this->news());
        self::assertSame($profit, $this->json()['log']['counters']['profitMinor']);
        $version = $this->json()['log']['version'];

        $this->postJson('/api/v1/outposts/sant-andrea', $sale);
        self::assertResponseIsSuccessful();
        self::assertArrayNotHasKey('log', $this->json(), 'A repeated order pays its first receipt again and no deed.');
        $this->log();
        self::assertSame($version, $this->json()['version']);
        self::assertSame($profit, $this->json()['counters']['profitMinor'], 'The receipt was counted when it was written.');
        self::assertSame(1, $this->json()['counters']['profitable']);
        self::assertSame([], static::getContainer()->get(LedgerAudit::class)->checkAll(), 'The log moves no silver.');
    }

    public function testANightAndTheCreaturesOfTheSeaAreSeenFromTheShipsOwnPlace(): void
    {
        $captain = $this->sailor('Marco');
        $this->log();
        static::mockTime('2026-07-01 08:54:30 UTC');
        $this->place($captain, -222901, 820434);
        self::assertSame(['species:striped-dolphin'], $this->look());

        static::mockTime('2026-12-22 22:10:00 UTC');
        $this->place($captain, 219300, -55660);
        self::assertSame(['goal:first-night'], $this->look());
        static::mockTime('2026-12-23 02:10:00 UTC');
        $this->place($captain, 219300, -55660);
        self::assertSame([], $this->look());

        // Asleep at the quay is not a night at sea.
        static::mockTime('2026-12-24 22:10:00 UTC');
        $quay = (static::getContainer()->get(WorldMap::class)->settlement(self::VENICE) ?? self::fail())['quay'];
        $this->place($captain, $quay['x'], $quay['z']);
        $this->look();
        $this->log();
        self::assertSame(1, $this->json()['counters']['nights']);
    }

    public function testAShipWhoseCaptainLeftTheHelmReportsNothing(): void
    {
        $captain = $this->sailor('Marco');
        $this->log();
        $this->place($captain, 219300, -55660);
        $this->makeSail();
        $this->db()->executeStatement('UPDATE movement_actor SET lease_until_ms = 1');
        $this->postJson('/api/v1/movement/sync', ['epoch' => 1, 'look' => true]);
        self::assertGreaterThanOrEqual(400, $this->client->getResponse()->getStatusCode());
        self::assertSame([], $this->log());
    }

    public function testAHailCountsOncePerCrewAndNeedsAnOpenedLog(): void
    {
        static::mockTime('2026-12-13 12:00:00 UTC');
        $this->sailor('Marco');
        $spawn = static::getContainer()->get(MovementData::class)->spawn();
        $now = (int) static::getContainer()->get('clock')->now()->format('Uv');
        $crews = [];
        foreach (static::getContainer()->get(Shipping::class)->nearbyFleet($spawn, $now) as $entry) {
            if ($entry['range'] <= 1500) {
                $crews[] = -$entry['ship']['id'];
            }
        }
        self::assertGreaterThanOrEqual(2, \count($crews));
        $hail = function (int $crew): void {
            $this->postJson('/api/v1/movement/hail/'.$crew, ['epoch' => 1]);
            self::assertResponseIsSuccessful();
        };
        $hail($crews[0]);
        self::assertSame(0, (int) $this->db()->fetchOne('SELECT COUNT(*) FROM captain_log'));
        $this->log();
        self::assertArrayNotHasKey('hails', $this->json()['counters']);

        $hail($crews[0]);
        self::assertSame(['goal:first-hail'], $this->news());
        self::assertSame(['hails' => 1], $this->json()['log']['counters']);
        $hail($crews[0]);
        self::assertArrayNotHasKey('log', $this->json());
        $hail($crews[1]);
        self::assertSame(['hails' => 2], $this->json()['log']['counters']);
        $this->postJson('/api/v1/movement/hail/-999999', ['epoch' => 1]);
        self::assertGreaterThanOrEqual(400, $this->client->getResponse()->getStatusCode());
        $this->log();
        self::assertSame(2, $this->json()['counters']['hails'], 'A refused hail is no hail.');
    }

    public function testReceiptsOfFishingSignalsAndPrizesAreRead(): void
    {
        $captain = $this->sailor('Marco');
        $this->place($captain, 219300, -55660);
        $this->receipt($captain, 'fishing', ['side' => 'cast', 'settlementId' => self::VENICE, 'units' => 0]);
        $this->receipt($captain, 'fishing', ['side' => 'haul', 'settlementId' => self::VENICE, 'units' => 12, 'groundKind' => 'reef']);
        $this->receipt($captain, 'signal', ['action' => 'menace', 'reputation' => -16, 'silverMinor' => 700]);
        self::assertWrites(['ground:reef', 'goal:first-catch', 'goal:polite-request', 'goal:no-friend-of-the-exchange'], $this->log());
        self::assertEquals(['catches' => 1, 'fishUnits' => 12, 'menace' => 1, 'infamy' => 16, 'plunderMinor' => 700], $this->json()['counters']);
        $this->receipt($captain, 'kraken_prize', []);
        self::assertContains('goal:kraken-toll', $this->log());
    }

    public function testALongHistoryIsWrittenUpInPages(): void
    {
        $captain = $this->sailor('Marco');
        for ($i = 0; $i <= Logbook::BATCH; ++$i) {
            $this->receipt($captain, 'fishing', ['side' => 'haul', 'settlementId' => self::VENICE, 'units' => 1, 'groundKind' => 'reef']);
        }
        $this->log();
        self::assertTrue($this->json()['more']);
        self::assertSame(Logbook::BATCH, $this->json()['counters']['catches']);
        $this->log();
        self::assertArrayNotHasKey('more', $this->json());
        self::assertSame(Logbook::BATCH + 1, $this->json()['counters']['catches']);
    }

    public function testADeedBetweenTwoPagesLosesNoEarlierReceipt(): void
    {
        $captain = $this->sailor('Marco');
        for ($i = 0; $i < Logbook::BATCH + 50; ++$i) {
            $this->receipt($captain, 'fishing', ['side' => 'haul', 'settlementId' => self::VENICE, 'units' => 1, 'groundKind' => 'reef']);
        }
        $this->log();
        self::assertTrue($this->json()['more']);

        $this->postJson('/api/v1/movement/dock/'.self::VENICE, ['epoch' => 1]);
        $this->postJson('/api/v1/markets/'.self::VENICE, self::BUY);
        $sale = ['commandId' => 'log-between-pages', 'side' => 'sell', 'units' => 5, 'minTotal' => 1] + self::BUY;
        unset($sale['maxTotal']);
        $this->postJson('/api/v1/markets/'.self::VENICE, $sale);
        self::assertResponseIsSuccessful();
        self::assertContains('good:grain', $this->news());

        $this->log();
        self::assertSame(Logbook::BATCH + 50, $this->json()['counters']['catches']);
    }

    public function testNothingButAVersionIsTakenFromTheBrowser(): void
    {
        $captain = $this->sailor('Marco');
        foreach (['-1', 'x', '1.5'] as $version) {
            $this->client->request('GET', self::API.'?version='.$version);
            self::assertGreaterThanOrEqual(400, $this->client->getResponse()->getStatusCode());
        }
        $this->postJson(self::API, ['entries' => [['goal', 'first-profit', 1, null]]]);
        self::assertResponseStatusCodeSame(405);
        $this->log();
        // A page that claims a sight only makes the server look.
        $this->place($captain, 219300, -55660);
        $this->postJson('/api/v1/movement/sync', ['epoch' => 1, 'look' => true, 'log' => ['entries' => [['landmark', self::VENICE, 1, null]]]]);
        self::assertSame([], $this->log());
    }

    public function testEachCaptainKeepsTheirOwnLogAndGuestsNone(): void
    {
        $user = $this->user('Marco');
        $roster = static::getContainer()->get(CaptainRoster::class);
        $first = $roster->commission($user, 'Marco', self::VENICE);
        $this->depositFixture($user, $first);
        $second = $roster->commission($user, 'Bianca', self::VENICE);
        $this->client->loginUser($user);
        $this->postJson('/api/v1/movement/join', self::JOIN, ['HTTP_X_MAESTRALE_CAPTAIN' => (string) $first]);
        self::assertResponseIsSuccessful();
        $this->place($first, 219300, -55660);
        $read = fn (int $captain) => $this->client->request('GET', self::API, server: ['HTTP_X_MAESTRALE_CAPTAIN' => (string) $captain]);
        $read($first);
        $this->makeSail(['HTTP_X_MAESTRALE_CAPTAIN' => (string) $first]);
        $this->postJson('/api/v1/movement/sync', ['epoch' => 1, 'look' => true], ['HTTP_X_MAESTRALE_CAPTAIN' => (string) $first]);
        foreach ([[$first, 1], [$second, 0]] as [$captain, $entries]) {
            $read($captain);
            self::assertResponseIsSuccessful();
            self::assertCount($entries, $this->json()['entries']);
        }
        $this->client->loginUser($this->user('Stranger'));
        $this->client->request('GET', self::API);
        self::assertSame('no_captain', $this->errorCode());
        $read($first);
        self::assertResponseStatusCodeSame(409);
        self::assertSame('captain_unknown', $this->errorCode());

        $this->client->restart();
        $this->postJson('/api/v1/auth/guest', []);
        $this->postJson('/api/v1/movement/join', self::JOIN);
        self::assertResponseIsSuccessful();
        $this->client->request('GET', self::API);
        self::assertResponseStatusCodeSame(401);
        self::assertSame(2, (int) $this->db()->fetchOne('SELECT COUNT(*) FROM captain_log'));
    }

    #[SkipDatabaseRollback]
    public function testTwoTabsAtOnceWriteOneLog(): void
    {
        $captain = $this->sailor('Marco');
        try {
            for ($i = 0; $i < 12; ++$i) {
                $this->receipt($captain, 'fishing', ['side' => 'haul', 'settlementId' => self::VENICE, 'units' => 2, 'groundKind' => 'reef']);
            }
            $answers = ParallelWorkers::run('log-worker.php', array_fill(0, 3, [(string) $captain, self::NOON]));
            foreach ($answers as $answer) {
                self::assertSame(12, json_decode($answer, true, 8, \JSON_THROW_ON_ERROR)['counters']['catches']);
            }
            self::assertSame(1, (int) $this->db()->fetchOne('SELECT COUNT(*) FROM captain_log'));
        } finally {
            $this->db()->executeStatement('DELETE FROM user_account WHERE id = (SELECT user_id FROM captain WHERE id = ?)', [$captain]);
        }
        self::assertSame(0, (int) $this->db()->fetchOne('SELECT COUNT(*) FROM captain_log'), 'A deleted account takes its logs along.');
    }

    #[SkipDatabaseRollback]
    public function testTheMigrationGoesDownAndUpAndTheReceiptsFillTheLogAgain(): void
    {
        $db = $this->db();
        $schema = $db->createSchemaManager();
        $tables = $schema->listTableNames();
        $run = static function (string $way) use ($db): void {
            // The commission in hand is a later column of the same table.
            $versions = [Version20261223090000::class, Version20261224100000::class];
            foreach ('up' === $way ? $versions : array_reverse($versions) as $version) {
                $migration = new $version($db, new NullLogger());
                $migration->$way(new Schema());
                foreach ($migration->getSql() as $query) {
                    $db->executeStatement($query->getStatement());
                }
            }
        };
        $captain = $this->sailor('Marco');
        try {
            $this->receipt($captain, 'fishing', ['side' => 'haul', 'settlementId' => self::VENICE, 'units' => 2, 'groundKind' => 'reef']);
            $before = $this->log();
            $run('down');
            self::assertEqualsCanonicalizing(array_values(array_diff($tables, ['captain_log'])), $schema->listTableNames());
            $run('up');
            self::assertContains('goal:first-catch', $before);
            self::assertSame($before, $this->log());
        } finally {
            if (!$schema->tablesExist(['captain_log'])) {
                $run('up');
            }
            $db->executeStatement('DELETE FROM user_account WHERE id = (SELECT user_id FROM captain WHERE id = ?)', [$captain]);
        }
        self::assertEqualsCanonicalizing($tables, $schema->listTableNames());
    }

    public function testEveryGoalNamesAMeasureTheServerKeeps(): void
    {
        $rules = static::getContainer()->get(LogRules::class);
        $log = new \App\Log\LogState();
        $data = json_decode((string) file_get_contents(\dirname(__DIR__, 3).'/shared/data/captain/log.json'), true, 16, \JSON_THROW_ON_ERROR);
        $kept = array_keys(json_decode((string) file_get_contents(\dirname(__DIR__, 3).'/shared/data/captain/log-parity.json'), true, 16, \JSON_THROW_ON_ERROR)['measures']);
        foreach ($data['goals'] as $goal) {
            self::assertContains($goal['measure'], $kept, $goal['id']);
            self::assertSame(0, $rules->measured($log, $goal['measure']), $goal['id']);
        }
    }

    /** @param array<string,mixed> $response */
    private function receipt(int $captain, string $command, array $response): void
    {
        static $n = 0;
        $this->db()->insert('action_receipt', [
            'captain_id' => $captain, 'command_id' => 'log-receipt-'.++$n, 'command' => $command, 'request_hash' => hash('sha256', (string) $n, true),
            'response' => json_encode((object) $response, \JSON_THROW_ON_ERROR), 'revision_after' => 0, 'created_at' => '2026-12-22 12:00:00',
        ]);
    }
}
