<?php

declare(strict_types=1);

namespace App\Tests\Functional;

use App\Economy\LedgerAudit;
use App\Market\OutpostRules;
use App\Migrations\Version20261222160000;
use App\Tests\ParallelWorkers;
use DAMA\DoctrineTestBundle\PHPUnit\SkipDatabaseRollback;
use Doctrine\DBAL\Schema\Schema;
use Psr\Log\NullLogger;
use Symfony\Component\Clock\Test\ClockSensitiveTrait;

/** Provisions for forts, towers, lights and monasteries (docs/economy.md#outpost-provisions). */
final class OutpostTest extends WebCase
{
    use ClockSensitiveTrait;

    private const START = '2026-12-22 12:10:00 UTC';
    private const JOIN = ['sceneId' => 'sea:mediterranean', 'hullId' => 'hero-merchant'];
    private const VENICE = 'gn-3164603';
    private const FORT = '/api/v1/outposts/sant-andrea';
    private const DOCK = '/api/v1/movement/dock/sant-andrea';
    private const SALE = ['commandId' => 'fort-provisions-0001', 'commodity' => 'grain', 'units' => 10, 'epoch' => 1, 'minTotal' => 1];

    protected function setUp(): void
    {
        parent::setUp();
        static::mockTime(self::START);
    }

    /**
     * A captain who bought grain at Venice and lies off the fort. `$hold` replaces the cargo afterwards,
     * which the ledger audit cannot explain.
     *
     * @param array<string,int>|null $hold
     */
    private function shipAt(string $name, ?array $hold = null): int
    {
        $this->client->loginUser($this->user($name));
        $this->postJson('/api/v1/movement/join', self::JOIN);
        self::assertResponseIsSuccessful();
        $actor = (int) $this->json()['plan']['actorId'];
        $this->postJson('/api/v1/movement/dock/'.self::VENICE, ['epoch' => 1]);
        $this->postJson('/api/v1/markets/'.self::VENICE, ['commandId' => 'venice-grain-0001', 'epoch' => 1, 'commodity' => 'grain', 'side' => 'buy', 'units' => 40, 'maxTotal' => 20000]);
        self::assertResponseIsSuccessful();
        $this->placeShip($actor, 'sant-andrea');
        $captain = (int) $this->db()->fetchOne('SELECT captain_id FROM movement_actor WHERE id = ?', [$actor]);
        if (null !== $hold) {
            $this->db()->delete('captain_cargo', ['captain_id' => $captain]);
            foreach ($hold as $good => $units) {
                $this->db()->insert('captain_cargo', ['captain_id' => $captain, 'store' => 'hold', 'commodity_id' => $good, 'units' => $units]);
            }
        }

        return $captain;
    }

    private function placeShip(int $actor, string $outpost): void
    {
        $at = self::getContainer()->get(OutpostRules::class)->find($outpost)['approach'] ?? self::fail($outpost);
        $this->db()->executeStatement("UPDATE movement_actor SET plan = JSON_SET(plan, '$.start.x', CAST(? AS DOUBLE), '$.start.z', CAST(? AS DOUBLE), '$.legs', JSON_ARRAY()) WHERE id = ?", [$at['x'], $at['z'], $actor]);
    }

    /** @return array<string,mixed> */
    private function board(): array
    {
        $this->client->request('GET', self::FORT);
        self::assertResponseIsSuccessful();

        return $this->json()['board'];
    }

    private function refused(string $code, string $uri = self::FORT, int $status = 409): void
    {
        self::assertSame($code, $this->errorCode(), (string) $this->client->getResponse()->getContent());
        self::assertResponseStatusCodeSame($status, $uri);
    }

    public function testDockSellAndLeave(): void
    {
        $this->shipAt('Provisioner');
        $this->postJson(self::DOCK, ['epoch' => 1]);
        self::assertResponseIsSuccessful();
        $before = $this->board();
        self::assertSame(['grain', 'salted-fish', 'wine', 'olive-oil'], array_keys($before['lines']));
        self::assertArrayNotHasKey('quotes', $before);
        self::assertSame(['grain' => 40], $before['hold']);

        $this->postJson(self::FORT, self::SALE);
        self::assertResponseIsSuccessful();
        ['board' => $board, 'receipt' => $receipt] = $this->json();
        self::assertSame('outpost', $receipt['kind']);
        self::assertSame(['Fort Sant\'Andrea', 'grain', 10], [$receipt['outpostName'], $receipt['commodity'], $receipt['units']]);
        $paid = intdiv(10 * $before['cost']['hold']['grain'], 40);
        self::assertGreaterThan($paid, $receipt['total'], 'Grain from Venice sells at a profit.');
        self::assertSame($before['purse'] + $receipt['total'], $board['purse']);
        self::assertSame(['grain' => 30], $board['hold']);
        self::assertSame($before['cost']['hold']['grain'] - $paid, $board['cost']['hold']['grain']);
        self::assertSame($before['stock']['grain'] + 10, $board['stock']['grain']);
        self::assertSame($receipt['stockAfter'], $board['stock']['grain']);
        self::assertSame([], self::getContainer()->get(LedgerAudit::class)->checkAll());

        $this->postJson('/api/v1/movement/intent', ['epoch' => 1, 'seq' => 1, 'headingDeg' => 90, 'sails' => 'full', 'rowing' => false]);
        self::assertResponseIsSuccessful();
        self::assertNull($this->db()->fetchOne('SELECT town_walk FROM movement_actor'));
        $this->postJson(self::FORT, ['commandId' => 'fort-provisions-0002'] + self::SALE);
        $this->refused('not_lying_off');
    }

    public function testALostReplyAnswersTheSameReceiptOnceEvenAfterRejoining(): void
    {
        $this->shipAt('Provisioner');
        $this->postJson(self::FORT, self::SALE);
        $first = $this->json();
        $this->postJson(self::FORT, self::SALE);
        self::assertSame($first['receipt'], $this->json()['receipt']);
        self::assertSame($first['board']['purse'], $this->json()['board']['purse']);
        $this->postJson(self::FORT, ['units' => 11] + self::SALE);
        $this->refused('idempotency_conflict');

        // The reply was lost and the page reloaded: the new helm still learns what the old order did.
        $this->postJson('/api/v1/movement/join', self::JOIN);
        self::assertSame(2, $this->json()['epoch']);
        $this->postJson(self::FORT, self::SALE);
        self::assertSame($first['receipt'], $this->json()['receipt']);
        self::assertSame(['grain' => 30], $this->json()['board']['hold']);
        self::assertSame(2, (int) $this->db()->fetchOne("SELECT COUNT(*) FROM ledger_entry WHERE counterparty = 'outpost:sant-andrea'"));
        $this->postJson(self::FORT, ['commandId' => 'fort-provisions-0002'] + self::SALE);
        $this->refused('helm_required');
        self::assertSame([], self::getContainer()->get(LedgerAudit::class)->checkAll());
    }

    public function testRefusesWhatCannotBeSold(): void
    {
        $captain = $this->shipAt('Provisioner', ['grain' => 500, 'silk' => 2]);
        $purse = (int) $this->db()->fetchOne('SELECT purse_minor FROM captain WHERE id = ?', [$captain]);
        $line = $this->board()['lines']['grain'];
        $room = 2 * $line['target'] - $this->board()['stock']['grain'];
        foreach ([
            ['not_wanted', ['commodity' => 'silk']],
            ['not_aboard', ['commodity' => 'wine']],
            ['not_aboard', ['units' => 501]],
            ['store_full', ['units' => $room + 1]],
            ['price_changed', ['minTotal' => 900000]],
            ['helm_required', ['epoch' => 2]],
        ] as [$code, $edit]) {
            $this->postJson(self::FORT, $edit + self::SALE);
            $this->refused($code);
        }
        $this->postJson(self::FORT, ['units' => $room + 1] + self::SALE);
        self::assertSame($room, $this->json()['error']['available']);
        $this->postJson(self::FORT, ['minTotal' => 900000] + self::SALE);
        self::assertSame(10, $this->json()['error']['units']);
        self::assertGreaterThan(1000, $this->json()['error']['total']);
        $this->postJson(self::FORT, ['commodity' => 'moon-cheese'] + self::SALE);
        $this->refused('unknown_goods', status: 422);
        foreach ([['units' => 0], ['units' => -5], ['units' => 1.5], ['units' => '10'], ['minTotal' => null], ['epoch' => 0], ['commandId' => 'x'], ['total' => 99999], ['stock' => 0]] as $edit) {
            $this->postJson(self::FORT, $edit + self::SALE);
            $this->refused('invalid_order', status: 422);
        }
        self::assertSame($purse, (int) $this->db()->fetchOne('SELECT purse_minor FROM captain WHERE id = ?', [$captain]));
        self::assertSame(0, (int) $this->db()->fetchOne("SELECT COUNT(*) FROM action_receipt WHERE command = 'outpost'"));

        // The last sack that fits is bought; the next is not.
        $this->postJson(self::FORT, ['units' => $room] + self::SALE);
        self::assertResponseIsSuccessful();
        $this->postJson(self::FORT, ['commandId' => 'fort-provisions-0002', 'units' => 1] + self::SALE);
        $this->refused('store_full');
        self::assertStringContainsString('all the grain it can store', $this->json()['error']['message']);
    }

    public function testOnlyAStoppedShipInReachCanDockOrSell(): void
    {
        $this->shipAt('Provisioner');
        $start = json_decode((string) $this->db()->fetchOne('SELECT plan FROM movement_actor'), true, 32, \JSON_THROW_ON_ERROR)['start'];
        $move = fn (float $east) => $this->db()->executeStatement("UPDATE movement_actor SET plan = JSON_SET(plan, '$.start.x', CAST(? AS DOUBLE))", [$start['x'] + $east]);
        $move(2000);
        $this->postJson(self::DOCK, ['epoch' => 1]);
        $this->refused('not_lying_off');
        $this->postJson(self::FORT, self::SALE);
        $this->refused('not_lying_off');
        $move(0);
        $this->db()->executeStatement('UPDATE movement_actor SET anchored = 1');
        $this->postJson(self::DOCK, ['epoch' => 1]);
        $this->refused('not_lying_off');
        $this->postJson(self::FORT, self::SALE);
        $this->refused('not_lying_off');
        $this->db()->executeStatement('UPDATE movement_actor SET anchored = 0');
        // Another fort is not this fort.
        $this->postJson('/api/v1/outposts/corfu-old', self::SALE);
        $this->refused('not_lying_off');

        $this->postJson('/api/v1/movement/dock/torre-serpe', ['epoch' => 1]);
        $this->refused('outpost_closed');
        $this->postJson('/api/v1/outposts/torre-serpe', self::SALE);
        $this->refused('outpost_closed');
        // A temple, a light that belongs to a port town, and nothing at all.
        foreach (['paestum', 'lanterna-genova', 'nowhere-fort'] as $id) {
            $this->postJson('/api/v1/outposts/'.$id, self::SALE);
            $this->refused('outpost_unknown', status: 404);
        }
        $this->postJson('/api/v1/movement/dock/nowhere-fort', ['epoch' => 1]);
        $this->refused('not_at_quay');
        self::assertSame(0, (int) $this->db()->fetchOne('SELECT COUNT(*) FROM outpost_stock'));
    }

    public function testThePeopleEatTheStoreDownAgain(): void
    {
        $this->shipAt('Provisioner');
        $rested = $this->board()['stock']['grain'];
        $this->postJson(self::FORT, ['units' => 20] + self::SALE);
        $filled = $this->json()['board']['stock']['grain'];
        $stock = function (string $at): int {
            static::mockTime($at);
            $this->db()->executeStatement('UPDATE movement_actor SET lease_until_ms = lease_until_ms + 400000000');

            return $this->board()['stock']['grain'];
        };
        $day = $stock('2026-12-23 12:10:00 UTC');
        self::assertLessThan($filled, $day);
        self::assertSame($day, $this->board()['stock']['grain'], 'Looking changes nothing.');
        self::assertSame($rested, $stock('2026-12-25 12:10:00 UTC'));
        self::assertSame($filled, (int) $this->db()->fetchOne("SELECT units FROM outpost_stock WHERE commodity_id = 'grain'"), 'No write is needed for the time that passed.');
    }

    public function testNeedsAreKnownOnlyThroughTheFleetsOwnVisits(): void
    {
        $this->shipAt('Provisioner');
        $this->client->request('GET', '/api/v1/outposts');
        self::assertSame([], $this->json()['entries']);
        $this->postJson(self::DOCK, ['epoch' => 1]);
        $this->client->request('GET', '/api/v1/outposts');
        $seen = $this->json()['entries']['sant-andrea'];
        self::assertSame($this->board()['stock'], $seen['stock']);
        $this->postJson(self::FORT, self::SALE);
        $this->client->request('GET', '/api/v1/outposts');
        self::assertSame($seen['stock']['grain'] + 10, $this->json()['entries']['sant-andrea']['stock']['grain']);

        $this->client->loginUser($this->user('Stranger'));
        $this->postJson('/api/v1/movement/join', self::JOIN);
        $this->client->request('GET', '/api/v1/outposts');
        self::assertSame([], $this->json()['entries']);
        $board = $this->board();
        self::assertSame([], $board['stock']);
        self::assertArrayNotHasKey('lines', $board);
    }

    public function testAGuestMayLieOffButKeepsItsSalesInItsOwnPage(): void
    {
        $this->postJson('/api/v1/auth/guest', []);
        $this->postJson('/api/v1/movement/join', self::JOIN);
        self::assertResponseIsSuccessful();
        $this->placeShip((int) $this->json()['plan']['actorId'], 'sant-andrea');
        $this->postJson(self::DOCK, ['epoch' => 1]);
        self::assertResponseIsSuccessful();
        $this->postJson(self::FORT, self::SALE);
        self::assertResponseStatusCodeSame(401);
        $this->client->request('GET', '/api/v1/outposts');
        self::assertResponseStatusCodeSame(401);
        self::assertSame(0, (int) $this->db()->fetchOne('SELECT COUNT(*) FROM outpost_sighting'));
    }

    /**
     * The tests without a rollback also bought grain at Venice, which writes its market and an activity event.
     *
     * @param list<int> $users
     */
    private function clearCommitted(array $users): void
    {
        foreach (['outpost_stock', 'port_stock', 'market_stock_change'] as $table) {
            $this->db()->executeStatement('DELETE FROM '.$table);
        }
        $this->db()->executeStatement("DELETE FROM audit_event WHERE type = 'market.activity'");
        foreach ($users as $user) {
            $this->db()->executeStatement('DELETE FROM user_account WHERE id = ?', [$user]);
        }
    }

    #[SkipDatabaseRollback]
    public function testTwoCaptainsRacingForTheLastRoomNeverOverfillTheStore(): void
    {
        $jobs = $ids = [];
        try {
            foreach (['Racer one', 'Racer two'] as $n => $name) {
                $captain = $this->shipAt($name);
                $user = (int) $this->db()->fetchOne('SELECT user_id FROM captain WHERE id = ?', [$captain]);
                $ids[] = $user;
                $jobs[] = [(string) $user, (string) $captain, self::START, 'race-provisions-000'.$n, '20'];
            }
            $line = $this->board()['lines']['grain'];
            $rested = $this->board()['stock']['grain'];
            self::assertGreaterThan(2 * $line['target'] - $rested, 40, 'Both loads together must not fit.');
            // The first captain also sends the same order twice at once.
            $answers = ParallelWorkers::run('outpost-worker.php', [...$jobs, $jobs[0]]);
            self::assertSame($answers[0], $answers[2], 'One command has one outcome.');
            $sold = array_filter([$answers[0], $answers[1]], static fn (string $a): bool => 'store_full' !== $a);
            self::assertCount(1, $sold);
            self::assertSame($rested + 20, json_decode(implode('', $sold), true, 4, \JSON_THROW_ON_ERROR)['stockAfter']);
            self::assertSame($rested + 20, (int) $this->db()->fetchOne("SELECT units FROM outpost_stock WHERE outpost_id = 'sant-andrea' AND commodity_id = 'grain'"));
            self::assertSame(1, (int) $this->db()->fetchOne("SELECT COUNT(*) FROM action_receipt WHERE command = 'outpost'"));
            self::assertSame([], self::getContainer()->get(LedgerAudit::class)->checkAll());
        } finally {
            $this->clearCommitted($ids);
        }
    }

    #[SkipDatabaseRollback]
    public function testTheMigrationGoesDownAndUpAgain(): void
    {
        $db = $this->db();
        $schema = $db->createSchemaManager();
        $tables = $schema->listTableNames();
        $run = static function (string $way) use ($db): void {
            $migration = new Version20261222160000($db, new NullLogger());
            $migration->$way(new Schema());
            foreach ($migration->getSql() as $query) {
                $db->executeStatement($query->getStatement());
            }
        };
        $captain = $this->shipAt('Provisioner');
        $user = (int) $db->fetchOne('SELECT user_id FROM captain WHERE id = ?', [$captain]);
        try {
            $this->postJson(self::DOCK, ['epoch' => 1]);
            $this->postJson(self::FORT, self::SALE);
            self::assertResponseIsSuccessful();
            self::assertNotNull($db->fetchOne('SELECT town_walk FROM movement_actor WHERE captain_id = ?', [$captain]));
            $run('down');
            self::assertEqualsCanonicalizing(array_values(array_diff($tables, ['outpost_stock', 'outpost_sighting'])), $schema->listTableNames());
            self::assertNull($db->fetchOne('SELECT town_walk FROM movement_actor WHERE captain_id = ?', [$captain]), 'The previous release has no town for this visit.');
            self::assertSame(1, (int) $db->fetchOne("SELECT COUNT(*) FROM action_receipt WHERE command = 'outpost'"), 'What was earned stays.');
        } finally {
            if (!$schema->tablesExist(['outpost_stock', 'outpost_sighting'])) {
                $run('up');
            }
            $this->clearCommitted([$user]);
        }
        self::assertEqualsCanonicalizing($tables, $schema->listTableNames());
    }
}
