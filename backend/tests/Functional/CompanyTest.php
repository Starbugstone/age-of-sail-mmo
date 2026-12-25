<?php

declare(strict_types=1);

namespace App\Tests\Functional;

use App\Calling\CallingRecord;
use App\Company\CompanyState;
use App\Company\Officers;
use App\Company\Wardroom;
use App\Economy\LedgerAudit;
use App\Migrations\Version20261223140000;
use App\Movement\MovementService;
use App\World\WorldMap;
use DAMA\DoctrineTestBundle\PHPUnit\SkipDatabaseRollback;
use Doctrine\DBAL\Schema\Schema;
use Psr\Log\NullLogger;
use Symfony\Component\Clock\Test\ClockSensitiveTrait;

/** Officers: found, signed on, paid and at work, all by the server (docs/ships-company.md). */
final class CompanyTest extends WebCase
{
    use ClockSensitiveTrait;

    private const API = '/api/v1/captain/company';
    private const JOIN = ['sceneId' => 'sea:mediterranean', 'hullId' => 'hero-merchant'];
    private const NOON = '2026-12-22 12:10:00 UTC';
    private const VENICE = 'gn-3164603';
    private const CHIOGGIA = 'gn-3178784';
    private const HIRE = ['commandId' => 'wardroom-hire-0001', 'epoch' => 1, 'action' => 'hire', 'officer' => 'supercargo', 'fork' => 0, 'total' => 2500];

    protected function setUp(): void
    {
        parent::setUp();
        static::mockTime(self::NOON);
    }

    /** Signs in, joins and answers with the captain. */
    private function sailor(string $name): int
    {
        $this->client->loginUser($this->user($name));
        $this->postJson('/api/v1/movement/join', self::JOIN);
        self::assertResponseIsSuccessful();

        return (int) $this->db()->fetchOne('SELECT captain_id FROM movement_actor WHERE id = ?', [$this->json()['plan']['actorId']]);
    }

    /** Enough renown for every berth, or for `$goals` goals only. */
    private function renown(int $captain, int $ports = 400): void
    {
        $towns = \array_slice(array_keys(static::getContainer()->get(WorldMap::class)->settlements()), 0, $ports);
        $this->db()->executeStatement("REPLACE INTO captain_log (captain_id, version, receipt_cursor, counters, hailed, entries) VALUES (?, 1, 0, '{}', '[]', ?)", [
            $captain, json_encode(array_map(static fn (string $id): array => ['port', $id, 1, null], $towns), \JSON_THROW_ON_ERROR),
        ]);
    }

    private function dock(string $port): void
    {
        $town = static::getContainer()->get(WorldMap::class)->settlement($port) ?? self::fail($port);
        $berth = MovementService::harbourSpawn($town['harbour'], $town['quay']);
        $now = (int) static::getContainer()->get('clock')->now()->format('Uv');
        $this->db()->executeStatement(
            "UPDATE movement_actor SET town_walk = NULL, lease_until_ms = ?, plan_end_ms = ?, plan = JSON_SET(plan, '$.t0', CAST(? AS SIGNED), '$.start.x', CAST(? AS DOUBLE), '$.start.z', CAST(? AS DOUBLE), '$.legs', JSON_ARRAY())",
            [$now + 60000, $now + 60000, $now, $berth->x, $berth->z],
        );
        $this->postJson('/api/v1/movement/dock/'.$port, ['epoch' => 1]);
        self::assertResponseIsSuccessful((string) $this->client->getResponse()->getContent());
    }

    /** @param array<string,mixed> $edit */
    private function order(array $edit): void
    {
        static $n = 0;
        $this->postJson(self::API, [...self::HIRE, 'commandId' => \sprintf('wardroom-order-%04d', ++$n), ...$edit]);
    }

    private function hire(string $officer): void
    {
        $this->order(['officer' => $officer, 'total' => static::getContainer()->get(Officers::class)->all[$officer]['signMinor']]);
        self::assertResponseIsSuccessful((string) $this->client->getResponse()->getContent());
    }

    private function refused(string $code, string $message): void
    {
        self::assertSame($code, $this->errorCode(), (string) $this->client->getResponse()->getContent());
        self::assertStringContainsString($message, $this->json()['error']['message']);
    }

    private function company(int $captain): CompanyState
    {
        return static::getContainer()->get(Wardroom::class)->read($captain);
    }

    private function purse(int $captain): int
    {
        return (int) $this->db()->fetchOne('SELECT purse_minor FROM captain WHERE id = ?', [$captain]);
    }

    /** @param array<string,mixed> $changes */
    private function rewrite(int $captain, array $changes): void
    {
        $this->db()->update('captain', ['company' => json_encode($this->company($captain)->with($changes), \JSON_THROW_ON_ERROR)], ['id' => $captain]);
    }

    private function assertBooksBalance(): void
    {
        self::assertSame([], static::getContainer()->get(LedgerAudit::class)->checkAll());
    }

    public function testAnOfficerIsFoundInATavernAndSignedOnOnce(): void
    {
        $captain = $this->sailor('Marco');
        $this->client->request('GET', self::API);
        self::assertSame([], $this->json()['company']['crew']);
        $this->dock(self::VENICE);
        self::assertSame(['supercargo'], $this->json()['company']['met']);
        $this->dock(self::VENICE);
        self::assertArrayNotHasKey('company', $this->json(), 'Docking again finds nobody new.');

        $this->postJson(self::API, self::HIRE);
        $this->refused('company_refused', 'Every berth is taken');
        $this->renown($captain);
        $purse = 30000;
        $this->postJson(self::API, ['total' => 1] + self::HIRE);
        $this->refused('price_changed', 'terms changed');
        $this->postJson(self::API, self::HIRE);
        self::assertResponseIsSuccessful();
        $receipt = $this->json()['receipt'];
        self::assertSame($purse - 2500, $receipt['purseMinor']);
        self::assertSame(['supercargo'], $this->json()['company']['crew']);
        self::assertSame($purse - 2500, $this->purse($captain));

        $this->postJson(self::API, self::HIRE);
        self::assertSame($receipt, $this->json()['receipt'], 'A lost reply is answered again.');
        self::assertArrayNotHasKey('company', $this->json());
        $this->postJson(self::API, ['officer' => 'pilot'] + self::HIRE);
        $this->refused('idempotency_conflict', '');
        self::assertSame($purse - 2500, $this->purse($captain));
        $this->order(['officer' => 'supercargo']);
        $this->refused('company_refused', 'already aboard');
        $this->order(['officer' => 'pilot', 'total' => 2500]);
        $this->refused('company_refused', 'not in this port');
        self::assertSame([['account' => 'purse', 'delta' => -2500, 'counterparty' => 'sink:company']], $this->db()->fetchAllAssociative("SELECT account, delta, counterparty FROM ledger_entry WHERE counterparty = 'sink:company'"));
        $this->assertBooksBalance();
    }

    public function testNonsenseIsRefusedBeforeAnyRowIsTouched(): void
    {
        $captain = $this->sailor('Marco');
        $this->dock(self::VENICE);
        foreach ([
            ['officer' => 'admiral'], ['officer' => ['supercargo']], ['action' => 'promote'], ['fork' => 2], ['fork' => '0'], ['total' => -1], ['total' => 1.5],
            ['total' => 2_000_000_000], ['epoch' => 0], ['epoch' => '1'], ['commandId' => 'short'], ['action' => 'pay'], ['wage' => 0],
        ] as $edit) {
            $this->postJson(self::API, [...self::HIRE, ...$edit]);
            self::assertResponseStatusCodeSame(422, json_encode($edit, \JSON_THROW_ON_ERROR));
        }
        self::assertSame([], $this->company($captain)->crew);
        $this->postJson(self::API, ['epoch' => 2] + self::HIRE);
        self::assertResponseStatusCodeSame(409);
        $this->db()->executeStatement('UPDATE movement_actor SET town_walk = NULL');
        $this->postJson(self::API, self::HIRE);
        self::assertGreaterThanOrEqual(400, $this->client->getResponse()->getStatusCode(), 'Officers sign on in port.');
        self::assertSame(0, (int) $this->db()->fetchOne("SELECT COUNT(*) FROM ledger_entry WHERE counterparty = 'sink:company'"));
    }

    public function testWagesAreTakenOnceForEachPassage(): void
    {
        $captain = $this->sailor('Marco');
        $this->renown($captain);
        $this->dock(self::VENICE);
        $this->hire('supercargo');
        $purse = $this->purse($captain);
        $this->dock(self::VENICE);
        self::assertSame($purse, $this->purse($captain), 'No passage, no wage.');

        $this->dock(self::CHIOGGIA);
        $paid = $this->company($captain)->paid;
        self::assertGreaterThan(0, $paid);
        self::assertLessThan(100, $paid, 'Chioggia is around the corner.');
        self::assertSame($purse - $paid, $this->purse($captain));
        self::assertSame($paid, $this->json()['company']['paid']);
        self::assertContains('fisher', $this->json()['company']['met']);
        self::assertSame(2, (int) $this->db()->fetchOne("SELECT COUNT(*) FROM market_book_entry WHERE source = 'letter'"), 'Two letters waited.');
        $this->dock(self::CHIOGGIA);
        self::assertSame($purse - $paid, $this->purse($captain));
        $this->assertBooksBalance();
    }

    public function testLettersAloneBringNoWages(): void
    {
        $captain = $this->sailor('Marco');
        $this->dock(self::VENICE);
        $this->rewrite($captain, ['paid' => 4000, 'port' => self::VENICE]);
        $this->db()->update('captain', ['calling' => json_encode(new CallingRecord(1, ['trader' => 9], ['penfriends']), \JSON_THROW_ON_ERROR)], ['id' => $captain]);
        $purse = $this->purse($captain);
        $this->dock(self::CHIOGGIA);
        self::assertSame(self::CHIOGGIA, $this->company($captain)->port);
        self::assertSame(0, $this->company($captain)->paid, 'The last payday is not this one.');
        self::assertSame($purse, $this->purse($captain));
    }

    public function testAnEmptyPurseStopsTheWorkUntilTheDebtIsPaid(): void
    {
        $captain = $this->sailor('Marco');
        $this->renown($captain);
        $this->dock(self::CHIOGGIA);
        $this->hire('fisher');
        $this->rewrite($captain, ['owed' => 4000]);
        $purse = $this->purse($captain);
        $this->db()->update('captain', ['purse_minor' => 1000], ['id' => $captain]);
        $this->dock(self::VENICE);
        $company = $this->company($captain);
        self::assertTrue($company->unpaid);
        self::assertSame(0, $this->purse($captain));
        self::assertGreaterThan(3000, $company->owed);
        $this->order(['action' => 'pay', 'officer' => '', 'total' => $company->owed]);
        self::assertResponseStatusCodeSame(409);
        $this->order(['officer' => 'supercargo']);
        $this->refused('company_refused', 'Pay your officers first');

        $this->db()->update('captain', ['purse_minor' => $purse], ['id' => $captain]);
        $this->order(['action' => 'pay', 'officer' => '', 'total' => $company->owed]);
        self::assertResponseIsSuccessful();
        self::assertSame($purse - $company->owed, $this->purse($captain));
        self::assertFalse($this->company($captain)->unpaid);
    }

    public function testASpecialityIsChosenOnceAndExperienceOutlastsTheShore(): void
    {
        $captain = $this->sailor('Marco');
        $this->renown($captain);
        $this->dock(self::VENICE);
        $this->hire('supercargo');
        $this->order(['action' => 'fork', 'total' => 0]);
        $this->refused('company_refused', 'nothing to choose');
        $this->rewrite($captain, ['xp' => ['supercargo' => 50]]);
        $this->order(['action' => 'fork', 'fork' => 1, 'total' => 0]);
        self::assertResponseIsSuccessful();
        $this->order(['action' => 'fork', 'total' => 0]);
        $this->refused('company_refused', 'nothing to choose');
        $this->order(['action' => 'release', 'total' => 0]);
        self::assertResponseIsSuccessful();
        self::assertSame([], $this->json()['company']['crew']);
        $this->hire('supercargo');
        $company = $this->company($captain);
        self::assertSame([['supercargo' => 50], ['supercargo' => 1]], [$company->xp, $company->forks]);
        $this->assertBooksBalance();
    }

    public function testOfficersChangeTheHoldThePricesAndTheirOwnShares(): void
    {
        $captain = $this->sailor('Marco');
        $this->renown($captain);
        $this->dock(self::VENICE);
        $this->hire('supercargo');
        $market = '/api/v1/markets/'.self::VENICE;
        $this->client->request('GET', $market);
        self::assertArrayNotHasKey('berthKg', $this->json()['board']);
        self::assertArrayNotHasKey('haggle', $this->json()['board']);
        $this->postJson($market, ['commandId' => 'company-grain-0001', 'epoch' => 1, 'commodity' => 'grain', 'side' => 'buy', 'units' => 40, 'maxTotal' => 20000]);
        self::assertResponseIsSuccessful();

        $this->dock(self::CHIOGGIA);
        $this->hire('fisher');
        $this->rewrite($captain, ['crew' => ['supercargo', 'fisher', 'chaplain'], 'xp' => ['supercargo' => 0, 'fisher' => 0, 'chaplain' => 0], 'owed' => 0]);
        $market = '/api/v1/markets/'.self::CHIOGGIA;
        $this->client->request('GET', $market);
        $board = $this->json()['board'];
        self::assertSame(5000, $board['berthKg']);
        self::assertSame(['sell' => 3], $board['haggle']);
        $this->postJson($market, ['commandId' => 'company-grain-0002', 'epoch' => 1, 'commodity' => 'grain', 'side' => 'sell', 'units' => 40, 'minTotal' => 1]);
        self::assertResponseIsSuccessful((string) $this->client->getResponse()->getContent());
        ['total' => $total, 'profit' => $profit] = $this->json()['receipt'];
        $company = $this->company($captain);
        self::assertSame(intdiv(4 * max(0, $profit), 100), $company->owed);
        self::assertSame(1, $company->xp['chaplain']);
        $plain = $this->json()['board'];
        self::assertGreaterThan(0, $total);
        self::assertSame(5000, $plain['berthKg']);
        self::assertSame(42, (int) $this->db()->fetchOne('SELECT load_permille FROM movement_actor'), 'The nets alone weigh 5 t of 120.');
        $this->assertBooksBalance();
    }

    public function testThePilotWorksAtSeaAndSleepsAfterADarkDeparture(): void
    {
        $captain = $this->sailor('Marco');
        $this->renown($captain);
        $this->dock('gn-745044');
        $this->hire('pilot');
        self::assertSame(1 << 10, $this->flags());
        $this->postJson('/api/v1/movement/sync', ['epoch' => 1]);
        self::assertSame(1, $this->json()['sea']['hands']);
        $sail = fn (int $seq, string $sails) => $this->postJson('/api/v1/movement/intent', ['epoch' => 1, 'seq' => $seq, 'headingDeg' => 90, 'sails' => $sails, 'rowing' => false]);
        $sail(1, 'full');
        self::assertResponseIsSuccessful();
        self::assertSame(1 << 10, $this->flags(), 'Noon.');

        $sail(2, 'furled');
        static::mockTime('2026-12-22 22:10:00 UTC');
        $this->dock('gn-745044');
        $sail(3, 'full');
        self::assertResponseIsSuccessful();
        self::assertSame(1 << 10 | Officers::ASLEEP, $this->flags());
        $this->postJson('/api/v1/movement/sync', ['epoch' => 1]);
        self::assertSame(1 | 1 << 12, $this->json()['sea']['hands']);
        $this->order(['action' => 'release', 'officer' => 'pilot', 'total' => 0]);
        self::assertResponseStatusCodeSame(409, 'Nobody is put ashore at sea.');
    }

    private function flags(): int
    {
        return (int) $this->db()->fetchOne('SELECT refits FROM movement_actor');
    }

    public function testEveryCaptainHasOfficersOfTheirOwnAndGuestsHaveNoneHere(): void
    {
        $captain = $this->sailor('Marco');
        $this->renown($captain);
        $this->dock(self::VENICE);
        $this->hire('supercargo');
        $this->client->loginUser($this->user('Bianca'));
        $this->client->request('GET', self::API);
        self::assertNull($this->json()['company'] ?? null);
        $this->client->request('GET', self::API, server: ['HTTP_X_MAESTRALE_CAPTAIN' => (string) $captain]);
        self::assertGreaterThanOrEqual(400, $this->client->getResponse()->getStatusCode());
        $this->client->restart();
        $this->client->request('GET', self::API);
        self::assertResponseStatusCodeSame(401);
    }

    #[SkipDatabaseRollback]
    public function testTheMigrationGoesDownAndUp(): void
    {
        $captain = $this->sailor('Marco');
        $db = $this->db();
        $run = static function (string $way) use ($db): void {
            $migration = new Version20261223140000($db, new NullLogger());
            $migration->$way(new Schema());
            foreach ($migration->getSql() as $query) {
                $db->executeStatement($query->getStatement());
            }
        };
        try {
            $db->executeStatement('UPDATE movement_actor SET refits = ? WHERE captain_id = ?', [3 | 1 << 10 | Officers::ASLEEP, $captain]);
            $run('down');
            self::assertSame(3, $this->flags(), 'The previous release finds only the refits it knows.');
            self::assertFalse($db->fetchOne("SELECT 1 FROM information_schema.columns WHERE table_schema = DATABASE() AND table_name = 'captain' AND column_name = 'company'"));
            $run('up');
            self::assertEquals(new CompanyState(), $this->company($captain));
        } finally {
            if (false === $db->fetchOne("SELECT 1 FROM information_schema.columns WHERE table_schema = DATABASE() AND table_name = 'captain' AND column_name = 'company'")) {
                $run('up');
            }
            $db->executeStatement('DELETE FROM user_account WHERE id = (SELECT user_id FROM captain WHERE id = ?)', [$captain]);
        }
    }
}
