<?php

declare(strict_types=1);

namespace App\Tests\Functional;

use App\Company\CompanyState;
use App\Economy\LedgerAudit;
use App\Migrations\Version20261223150000;
use App\Movement\MovementService;
use App\Story\StoryStore;
use App\Tests\ParallelWorkers;
use App\World\WorldMap;
use DAMA\DoctrineTestBundle\PHPUnit\SkipDatabaseRollback;
use Doctrine\DBAL\Schema\Schema;
use Psr\Log\NullLogger;
use Symfony\Component\Clock\Test\ClockSensitiveTrait;

/** Encounters, promises, finds and ornaments (docs/stories.md), decided by the server from its own state. */
final class StoryTest extends WebCase
{
    use ClockSensitiveTrait;

    private const LOG = '/api/v1/captain/log?story=-1';
    private const CHOICE = '/api/v1/captain/story/choice';
    private const JOIN = ['sceneId' => 'sea:mediterranean', 'hullId' => 'hero-merchant'];
    private const VENICE = 'gn-3164603';
    private const SFAX = 'gn-2467454';
    private const NOON = '2026-12-22 12:10:00 UTC';

    protected function setUp(): void
    {
        parent::setUp();
        static::mockTime(self::NOON);
    }

    private function sailor(string $name = 'Marco'): int
    {
        $this->client->loginUser($this->user($name));
        $this->postJson('/api/v1/movement/join', self::JOIN);
        self::assertResponseIsSuccessful();
        $captain = (int) $this->db()->fetchOne('SELECT captain_id FROM movement_actor WHERE id = ?', [$this->json()['plan']['actorId']]);
        $this->client->request('GET', self::LOG);
        self::assertResponseIsSuccessful();

        return $captain;
    }

    /** Lies the ship still at a point of the chart, with her lease running. */
    private function place(int $captain, float $x, float $z, ?string $docked = null): void
    {
        $now = (int) static::getContainer()->get('clock')->now()->format('Uv');
        $this->db()->executeStatement(
            "UPDATE movement_actor SET town_walk = ?, lease_until_ms = ?, plan_end_ms = ?, plan = JSON_SET(plan, '$.t0', CAST(? AS SIGNED), '$.start.x', CAST(? AS DOUBLE), '$.start.z', CAST(? AS DOUBLE), '$.start.v', 0, '$.legs', JSON_ARRAY(), '$.wind.sea', 'breeze') WHERE captain_id = ?",
            [null === $docked ? null : json_encode(['port' => $docked, 'at' => $now], \JSON_THROW_ON_ERROR), $now + 60000, $now + 60000, $now, $x, $z, $captain],
        );
    }

    private function berth(int $captain, string $port, bool $docked = true): void
    {
        $town = static::getContainer()->get(WorldMap::class)->settlement($port) ?? self::fail();
        $at = MovementService::harbourSpawn($town['harbour'], $town['quay']);
        $this->place($captain, $at->x, $at->z, $docked ? $port : null);
    }

    /** @param array<string,mixed> $progress */
    private function plot(int $captain, array $progress, int $seed = 7): void
    {
        $this->db()->update('captain_story', ['progress' => json_encode($progress, \JSON_THROW_ON_ERROR), 'seed' => $seed], ['captain_id' => $captain]);
    }

    /** @return array{id:string,port:?string,place:?string,from:int,until:?int,missed:?string} */
    private static function thread(string $id, ?string $port = null, ?string $place = null): array
    {
        return ['id' => $id, 'port' => $port, 'place' => $place, 'from' => 0, 'until' => null, 'missed' => null];
    }

    private function choose(string $encounter, string $choice, string $command = 'story-command-0001'): void
    {
        $this->postJson(self::CHOICE, ['commandId' => $command, 'epoch' => 1, 'encounter' => $encounter, 'choice' => $choice]);
    }

    private function cargo(int $captain, string $good, int $units): void
    {
        $this->postJson('/api/v1/movement/dock/'.self::VENICE, ['epoch' => 1]);
        $this->postJson('/api/v1/markets/'.self::VENICE, ['commandId' => 'story-buys-'.$good.'-01', 'epoch' => 1, 'commodity' => $good, 'side' => 'buy', 'units' => $units, 'maxTotal' => 30000]);
        self::assertResponseIsSuccessful();
    }

    private function audit(): void
    {
        self::assertSame([], static::getContainer()->get(LedgerAudit::class)->checkAll());
    }

    public function testDockingOffersOnceAndKeepsItsSecrets(): void
    {
        $captain = $this->sailor();
        self::assertSame(0, $this->json()['story']['version']);
        self::assertArrayNotHasKey('seed', $this->json()['story']);
        $this->berth($captain, self::VENICE, false);
        $dock = '/api/v1/movement/dock/'.self::VENICE;
        $this->postJson($dock, ['epoch' => 1]);
        self::assertResponseIsSuccessful();
        $story = $this->json()['story'];
        self::assertSame([1, 0, 'quay', self::VENICE], [$story['version'], $story['base'], $story['open']['at'], $story['open']['port']]);
        $this->postJson($dock, ['epoch' => 1]);
        self::assertArrayNotHasKey('story', $this->json());
        // Out and in again, from another tab or after a reload, is the same offer.
        $this->berth($captain, self::VENICE, false);
        $this->postJson($dock, ['epoch' => 1]);
        self::assertArrayNotHasKey('story', $this->json());
        $this->client->request('GET', '/api/v1/captain/log?story=1');
        self::assertSame(['version' => 1], $this->json()['story']);
        $this->client->request('GET', '/api/v1/captain/log?story=0');
        self::assertSame($story['open'], $this->json()['story']['open']);
    }

    public function testAStoryOnTheQuayStillWaitsForACaptainWhoWentAshoreAndCameBack(): void
    {
        $captain = $this->sailor();
        $this->berth($captain, self::VENICE, false);
        $this->postJson('/api/v1/movement/dock/'.self::VENICE, ['epoch' => 1]);
        self::assertResponseIsSuccessful();
        $look = ['skin' => 'Honey', 'hair' => 'Chestnut', 'coat' => 'Juniper', 'sash' => 'Gold', 'hat' => true, 'beard' => false, 'queue' => true];
        $this->postJson('/api/v1/movement/sync', ['epoch' => 1, 'town' => ['port' => self::VENICE, 'path' => [], 'heading' => 0, 'look' => $look]]);
        self::assertSame(self::VENICE, $this->json()['town']['port']);
        $this->postJson('/api/v1/movement/sync', ['epoch' => 1]);
        self::assertArrayNotHasKey('town', $this->json(), 'Back aboard, nobody sees the captain in the street.');
        $this->plot($captain, ['threads' => [self::thread('sealed-offer', self::VENICE)]]);
        $this->choose('sealed-offer', 'table');
        self::assertResponseIsSuccessful();
    }

    public function testALookAtSeaRaisesAMarkInOpenWater(): void
    {
        $captain = $this->sailor();
        $this->place($captain, 219300, -55660);
        $this->postJson('/api/v1/movement/sync', ['epoch' => 1]);
        self::assertArrayNotHasKey('story', $this->json());
        $this->postJson('/api/v1/movement/sync', ['epoch' => 1, 'have' => '', 'look' => true]);
        self::assertResponseIsSuccessful();
        $open = $this->json()['story']['open'];
        self::assertSame('sea', $open['at']);
        self::assertEqualsWithDelta(850, hypot($open['x'] - 219300, $open['z'] + 55660), 151);
        $this->choose($open['id'], 'leave');
        self::assertSame('story_gone', $this->errorCode(), 'The mark is still ahead.');
    }

    public function testAChoiceMovesSilverCargoAndStandingOnceThroughTheLedger(): void
    {
        $captain = $this->sailor();
        $this->berth($captain, self::VENICE, false);
        $this->cargo($captain, 'grain', 45);
        $purse = (int) $this->db()->fetchOne('SELECT purse_minor FROM captain WHERE id = ?', [$captain]);
        $this->plot($captain, ['threads' => [self::thread('fever-quay', self::SFAX), self::thread('widow-books')]]);
        $this->berth($captain, self::SFAX);
        $this->choose('fever-quay', 'surgeon');
        self::assertSame('story_needs', $this->errorCode(), 'No surgeon is aboard.');
        $this->choose('fever-quay', 'land');
        self::assertResponseIsSuccessful();
        $first = $this->json();
        self::assertSame(-40, $first['receipt']['good:grain']);
        self::assertSame(6, $first['receipt']['change']);
        self::assertSame([['fever-quay', 'land', 0]], array_map(static fn (array $d): array => \array_slice($d, 0, 3), $first['story']['done']));
        self::assertSame(6, (int) $this->db()->fetchOne('SELECT reputation FROM fleet_standing'));
        $this->choose('fever-quay', 'land');
        self::assertSame($first['receipt'], $this->json()['receipt'], 'A repeated command answers its first receipt.');
        $this->choose('widow-books', 'paid');
        self::assertSame('idempotency_conflict', $this->errorCode());
        $this->choose('widow-books', 'paid', 'story-command-0002');
        self::assertSame(900, $this->json()['receipt']['silverMinor']);
        self::assertSame($purse + 900, (int) $this->db()->fetchOne('SELECT purse_minor FROM captain WHERE id = ?', [$captain]));
        $this->choose('widow-books', 'paid', 'story-command-0003');
        self::assertSame('story_gone', $this->errorCode());
        self::assertSame(5, (int) $this->db()->fetchOne("SELECT units FROM captain_cargo WHERE store = 'hold' AND commodity_id = 'grain'"));
        self::assertSame(1, (int) $this->db()->fetchOne('SELECT signal_sequence FROM fleet_standing'));
        $this->audit();
    }

    public function testTheStandingLimitCountsEveryCaptainOfTheFleet(): void
    {
        $captain = $this->sailor();
        $this->berth($captain, self::VENICE, false);
        $this->cargo($captain, 'grain', 45);
        $this->sister($captain, [['fever-quay', 'land', 0, 1, self::SFAX], ['lamps-court', 'silent', 0, 2, self::VENICE]]);
        $this->client->request('GET', '/api/v1/captain/log?story=0');
        self::assertSame([[1, 6], [2, 8]], $this->json()['story']['others'], 'The page counts them before a choice.');
        $this->plot($captain, ['threads' => [self::thread('fever-quay', self::SFAX)]]);
        $this->berth($captain, self::SFAX);
        $this->choose('fever-quay', 'land');
        self::assertResponseIsSuccessful();
        self::assertSame(1, $this->json()['receipt']['change'], 'The other captain already earned 14 of the 15.');
        self::assertSame([[1, 6], [2, 8]], $this->json()['story']['others'], 'The log shows the choice as it counted.');
        self::assertSame(1, (int) $this->db()->fetchOne('SELECT reputation FROM fleet_standing'));
    }

    public function testAPageThatHoldsTheLogStillHearsWhatAnotherCaptainChose(): void
    {
        $captain = $this->sailor();
        $path = '/api/v1/captain/log?version='.$this->json()['version'].'&story='.$this->json()['story']['version'];
        $this->client->request('GET', $path);
        self::assertResponseIsSuccessful();
        $held = ['HTTP_IF_NONE_MATCH' => (string) $this->client->getResponse()->getEtag()];
        $this->client->request('GET', $path, server: $held);
        self::assertResponseStatusCodeSame(304);
        $this->sister($captain, [['fever-quay', 'land', 0, 1, self::SFAX]]);
        $this->client->request('GET', $path, server: $held);
        self::assertResponseStatusCodeSame(200);
        self::assertSame([[1, 6]], $this->json()['story']['others']);
    }

    public function testAFleetAtTheLimitStillPaysForABadChoice(): void
    {
        $captain = $this->sailor();
        $this->sister($captain, [['fever-quay', 'surgeon', 0, 1, self::SFAX], ['lamps-court', 'silent', 0, 2, self::VENICE]]);
        $this->db()->update('captain_story', ['done' => json_encode([['lamps-court', 'speak', 0, 3, self::VENICE]], \JSON_THROW_ON_ERROR)], ['captain_id' => $captain]);
        $this->plot($captain, ['threads' => [self::thread('house-again', self::SFAX)]]);
        $this->berth($captain, self::SFAX);
        $this->choose('house-again', 'list');
        self::assertResponseIsSuccessful();
        self::assertSame(-6, $this->json()['receipt']['change'], 'What came on top of the limit is not kept for later.');
    }

    /**
     * Another captain of the same account, with these choices made.
     *
     * @param list<array{string,string,int,int,string}> $done
     */
    private function sister(int $captain, array $done): void
    {
        $sister = $this->db()->fetchAssociative('SELECT * FROM captain WHERE id = ?', [$captain]);
        self::assertIsArray($sister);
        unset($sister['id']);
        $this->db()->insert('captain', ['name' => 'Bianca'] + $sister);
        $this->db()->insert('captain_story', [
            'captain_id' => (int) $this->db()->lastInsertId(), 'version' => 2, 'seed' => 7, 'progress' => '{}', 'finds' => '{}', 'dress' => '',
            'done' => json_encode($done, \JSON_THROW_ON_ERROR),
        ]);
    }

    public function testAStoryGivesAGoodTheCaptainNeverHeld(): void
    {
        $captain = $this->sailor();
        $this->plot($captain, ['threads' => [self::thread('coral-thanks')]]);
        $this->berth($captain, self::VENICE);
        $this->choose('coral-thanks', 'accept');
        self::assertResponseIsSuccessful();
        self::assertSame(1, $this->json()['receipt']['good:coral']);
        self::assertSame(1, (int) $this->db()->fetchOne("SELECT units FROM captain_cargo WHERE store = 'hold' AND commodity_id = 'coral' AND captain_id = ?", [$captain]));
        $this->audit();
    }

    public function testAnOfficerAboardAndPaidOpensAnotherChoice(): void
    {
        $captain = $this->sailor();
        $this->berth($captain, self::VENICE, false);
        $this->cargo($captain, 'grain', 45);
        $this->plot($captain, ['threads' => [self::thread('fever-quay', self::SFAX)]]);
        $this->berth($captain, self::SFAX);
        foreach ([true, false] as $unpaid) {
            $this->db()->update('captain', ['company' => json_encode(new CompanyState(rev: 1, crew: ['surgeon'], xp: ['surgeon' => 0], unpaid: $unpaid))], ['id' => $captain]);
            $this->choose('fever-quay', 'surgeon');
            self::assertSame($unpaid ? 'story_needs' : null, $this->json()['error']['code'] ?? null);
        }
        self::assertSame('surgeon', $this->json()['receipt']['choice']);
        $this->audit();
    }

    public function testAStoryCanComeBeforeTheFirstMarketAndCannotBeForced(): void
    {
        $captain = $this->sailor();
        $this->plot($captain, ['threads' => [self::thread('lamps-3', self::VENICE), self::thread('fever-quay', self::VENICE)]]);
        $this->berth($captain, self::VENICE);
        $this->choose('fever-quay', 'land');
        self::assertSame('story_short', $this->errorCode());
        $this->choose('lamps-3', 'pay', 'story-command-0002');
        self::assertResponseIsSuccessful();
        self::assertSame(-1200, $this->json()['receipt']['silverMinor']);
        foreach ([['lamps-court', 'speak'], ['no-such-tale', 'speak'], ['lamps-3', 'bribe']] as [$encounter, $choice]) {
            $this->choose($encounter, $choice, 'story-command-0004');
            self::assertSame('story_gone', $this->errorCode());
        }
        foreach ([['epoch' => 0], ['epoch' => 1, 'end' => 0], ['encounter' => 'X; DROP'], ['choice' => ['pay']], ['commandId' => 'short']] as $wrong) {
            $this->postJson(self::CHOICE, $wrong + ['commandId' => 'story-command-0005', 'epoch' => 1, 'encounter' => 'lamps-4', 'choice' => 'court']);
            self::assertSame('invalid_order', $this->errorCode());
        }
        $this->postJson(self::CHOICE, ['commandId' => 'story-command-0006', 'epoch' => 9, 'encounter' => 'lamps-4', 'choice' => 'court']);
        self::assertResponseStatusCodeSame(409);
        self::assertSame('not_joined', $this->errorCode());

        // The ship came back under a new epoch. A repeated order still hears what came of it, and one that never
        // arrived is refused with the code on which the page sends it anew (useStories.ts).
        $this->db()->executeStatement('UPDATE movement_actor SET epoch = epoch + 1 WHERE captain_id = ?', [$captain]);
        $this->choose('lamps-3', 'pay', 'story-command-0002');
        self::assertSame(-1200, $this->json()['receipt']['silverMinor']);
        $this->choose('lamps-4', 'court', 'story-command-0007');
        self::assertSame('superseded', $this->errorCode());
        $this->audit();
    }

    public function testAFullHoldIsRefusedWhateverTheEndWouldBe(): void
    {
        $captain = $this->sailor();
        $this->berth($captain, self::VENICE, false);
        $this->cargo($captain, 'salt', 10);
        $this->db()->executeStatement("UPDATE captain_cargo SET units = 2395 WHERE captain_id = ? AND commodity_id = 'salt'", [$captain]);
        foreach (range(1, 6) as $seed) {
            $this->plot($captain, ['threads' => [self::thread('wreck-shallows', self::VENICE)]], $seed);
            $this->berth($captain, self::VENICE);
            $this->choose('wreck-shallows', 'salvage', 'story-command-000'.$seed);
            self::assertSame('hold_full', $this->errorCode());
        }
    }

    public function testASightIsTakenAtRestAndItsOrnamentShowsToOthers(): void
    {
        $captain = $this->sailor();
        $actor = (int) $this->db()->fetchOne('SELECT id FROM movement_actor WHERE captain_id = ?', [$captain]);
        $find = fn (string $sight) => $this->postJson('/api/v1/captain/story/finds', ['epoch' => 1, 'sight' => $sight]);
        $dress = fn (mixed $chosen) => $this->sendJson('POST', '/api/v1/captain/story/dress', ['dress' => $chosen]);
        $this->berth($captain, self::VENICE);
        $find(self::SFAX);
        self::assertSame('story_gone', $this->errorCode());
        $find(self::VENICE);
        self::assertSame([self::VENICE], array_keys($this->json()['story']['finds']));
        $find(self::VENICE);
        self::assertResponseIsSuccessful();
        self::assertSame(1, $this->json()['story']['version']);

        $dress(['figurehead' => 'figurehead-gryphon']);
        self::assertSame('ornament_unknown', $this->errorCode());
        $dress('gold');
        self::assertSame('invalid_order', $this->errorCode());
        $rest = array_fill_keys(['brindisi-columns', 'sant-andrea', 'torre-serpe', 'tremiti', self::VENICE], 1);
        $this->db()->update('captain_story', ['finds' => json_encode($rest, \JSON_THROW_ON_ERROR)], ['captain_id' => $captain]);
        $dress(['figurehead' => 'figurehead-gryphon', 'name' => 'name-halcyon']);
        self::assertSame('6.0.0.0.0.2', $this->json()['story']['dress']);

        $this->client->loginUser($this->user('Lookout'));
        $this->postJson('/api/v1/movement/join', self::JOIN);
        $this->postJson('/api/v1/movement/sync', ['epoch' => 1]);
        $ship = array_column($this->json()['roster'], null, 'actorId')[$actor];
        self::assertSame('6.0.0.0.0.2', $ship['dress']);
        self::assertArrayNotHasKey('wear', $ship);
    }

    #[SkipDatabaseRollback]
    public function testTwoTabsAtOnceArePaidOnce(): void
    {
        $captain = $this->sailor();
        try {
            $this->plot($captain, ['threads' => [self::thread('widow-books')]]);
            $this->berth($captain, self::VENICE);
            $user = (string) $this->db()->fetchOne('SELECT user_id FROM captain WHERE id = ?', [$captain]);
            $answers = ParallelWorkers::run('story-worker.php', array_map(static fn (int $tab): array => [$user, (string) $captain, self::NOON, 'story-parallel-000'.$tab], range(1, 3)));
            sort($answers);
            self::assertSame(['paid 900', 'story_gone', 'story_gone'], array_map(trim(...), $answers));
            self::assertSame(1, (int) $this->db()->fetchOne("SELECT COUNT(*) FROM action_receipt WHERE command = 'story' AND captain_id = ?", [$captain]));
            $this->audit();
        } finally {
            $this->db()->executeStatement('DELETE FROM user_account WHERE id = (SELECT user_id FROM captain WHERE id = ?)', [$captain]);
        }
        self::assertSame(0, (int) $this->db()->fetchOne('SELECT COUNT(*) FROM captain_story'), 'A deleted account takes its stories along.');
    }

    #[SkipDatabaseRollback]
    public function testTheMigrationGoesDownAndUpAndACaptainStartsAgain(): void
    {
        $db = $this->db();
        $schema = $db->createSchemaManager();
        $tables = $schema->listTableNames();
        $run = static function (string $way) use ($db): void {
            $migration = new Version20261223150000($db, new NullLogger());
            $migration->$way(new Schema());
            foreach ($migration->getSql() as $query) {
                $db->executeStatement($query->getStatement());
            }
        };
        $captain = $this->sailor();
        try {
            $run('down');
            self::assertEqualsCanonicalizing(array_values(array_diff($tables, ['captain_story'])), $schema->listTableNames());
            $run('up');
            $this->client->request('GET', self::LOG);
            self::assertSame(0, $this->json()['story']['version']);
            self::assertNotNull(static::getContainer()->get(StoryStore::class)->find($captain));
        } finally {
            if (!$schema->tablesExist(['captain_story'])) {
                $run('up');
            }
            $db->executeStatement('DELETE FROM user_account WHERE id = (SELECT user_id FROM captain WHERE id = ?)', [$captain]);
        }
        self::assertEqualsCanonicalizing($tables, $schema->listTableNames());
    }
}
