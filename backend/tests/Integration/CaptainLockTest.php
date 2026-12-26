<?php

declare(strict_types=1);

namespace App\Tests\Integration;

use App\Captain\CaptainCatalog;
use App\Captain\CaptainState;
use App\Captain\CaptainStore;
use App\Captain\Command\CreateCaptain;
use App\Captain\Command\SetGuide;
use App\Economy\CaptainCommandRunner;
use App\Economy\CaptainSeed;
use App\Economy\Command;
use App\Economy\CommandAborted;
use App\Economy\CommandKey;
use App\Economy\Effects;
use App\Economy\Ledger;
use App\Economy\LedgerAudit;
use App\Movement\MovementData;
use App\Shipyard\Refits;
use App\Tests\Captains;
use App\Tests\KrakenFleet;
use App\Tests\ParallelWorkers;
use App\Tests\Unit\Movement\MovementFixtures;
use Doctrine\DBAL\Connection;
use Doctrine\DBAL\DriverManager;
use Symfony\Bundle\FrameworkBundle\Test\KernelTestCase;
use Symfony\Component\Clock\NativeClock;
use Symfony\Component\Process\InputStream;
use Symfony\Component\Process\Process;

/**
 * Two real connections outside the test transaction wrapper (DAMA), so locks and commits are
 * real. Rows are committed and deleted again in tearDown. Each lock wait is 1 s here.
 */
final class CaptainLockTest extends KernelTestCase
{
    private Connection $a;
    private Connection $b;
    private ?int $userId = null;

    protected function setUp(): void
    {
        self::bootKernel();
        /** @var Connection $default */
        $default = static::getContainer()->get('doctrine.dbal.default_connection');
        $params = $default->getParams();
        $this->a = DriverManager::getConnection($params);
        $this->b = DriverManager::getConnection($params);
        $email = 'lock-'.bin2hex(random_bytes(4)).'@example.test';
        $this->a->executeStatement(
            "INSERT INTO user_account (email, display_name, password, roles, created_at, email_verified_at, session_version) VALUES (?, ?, 'x', '[]', UTC_TIMESTAMP(), UTC_TIMESTAMP(), 1)",
            [$email, substr('Lock '.bin2hex(random_bytes(4)), 0, 24)],
        );
        $this->userId = (int) $this->a->lastInsertId();
    }

    protected function tearDown(): void
    {
        foreach ([$this->a, $this->b] as $c) {
            while ($c->isTransactionActive()) {
                $c->rollBack();
            }
        }
        try {
            $range = $this->a->fetchOne('SELECT id FROM captain WHERE user_id = ?', [$this->userId]);
            if (false !== $range) {
                self::assertSame([], (new LedgerAudit($this->a, Captains::catalog(), MovementFixtures::sharedDataDir()))->check((int) $range, (int) $range));
            }
        } finally {
            $this->a->executeStatement('DELETE FROM user_account WHERE id = ?', [$this->userId]);
            $this->a->close();
            $this->b->close();
            parent::tearDown();
        }
    }

    /** An order without a captain header reads the default captain first, and that read fixes what plain reads see. */
    public function testTheLastBusinessIsTheOneCommittedWhileTheOrderWaited(): void
    {
        $this->a->executeStatement("INSERT INTO captain (user_id, home_port, purse_minor, active_hull, look, revision, created_at, updated_at)
            VALUES (?, 'gn-3164603', 0, 'hero-merchant', '{}', 0, UTC_TIMESTAMP(), UTC_TIMESTAMP())", [$this->userId]);
        $captain = (int) $this->a->lastInsertId();
        $this->a->executeStatement('UPDATE user_account SET active_captain_id = ? WHERE id = ?', [$captain, $this->userId]);
        [$order, $trade] = [new CaptainStore($this->a), new CaptainStore($this->b)];
        $receipt = static fn (string $kind, string $port): int => $trade->insertReceipt($captain, CommandKey::of('last-business-'.$port, $kind, []), $kind, ['settlementId' => $port], 0, new \DateTimeImmutable());
        $receipt('market', 'gn-1');

        $this->a->beginTransaction();
        self::assertSame($captain, $order->activeId((int) $this->userId));
        $receipt('market', 'gn-2');
        $receipt('calling', 'gn-3');
        self::assertNotNull($order->lock($captain, (int) $this->userId));
        self::assertSame('gn-2', $order->lastBusinessPort($captain));
        $this->a->rollBack();
        $this->a->executeStatement('DELETE FROM action_receipt WHERE captain_id = ?', [$captain]);
    }

    public function testTwoCaptainsDockIntoTheSameBook(): void
    {
        $workers = [];
        $dock = new InputStream();
        foreach (['14:05:02', '14:05:01'] as $time) {
            $this->a->executeStatement("INSERT INTO captain (user_id, home_port, purse_minor, active_hull, look, revision, created_at, updated_at)
                VALUES (?, 'gn-3164603', 0, 'hero-merchant', '{}', 0, UTC_TIMESTAMP(), UTC_TIMESTAMP())", [$this->userId]);
            $workers[] = new Process([PHP_BINARY, __DIR__.'/../dock-worker.php', (string) $this->userId, (string) $this->a->lastInsertId(), '2026-12-17 '.$time.' UTC'], input: $dock);
        }
        // Both sessions join, then dock together and wait for the destination key held here. Docking locks the
        // gap below its captain too, so a session docking first could keep the other from ever joining.
        $this->a->beginTransaction();
        $this->a->executeStatement("INSERT INTO market_book_entry (account_id,port_id,observed_at,source,snapshot) VALUES (?, 'gn-3164603', 0, 'seeded', '{}')", [$this->userId]);
        foreach ($workers as $worker) {
            $worker->start();
        }
        foreach ($workers as $worker) {
            self::assertTrue($worker->waitUntil(static fn ($type, $output) => str_contains($output, 'joined')), $worker->getErrorOutput());
        }
        $dock->close();
        $deadline = microtime(true) + 15;
        do {
            usleep(1000);
            $running = array_filter($workers, static fn (Process $worker): bool => $worker->isRunning());
            $waiting = (int) $this->b->fetchOne("SELECT COUNT(*) FROM information_schema.processlist WHERE db = DATABASE() AND info LIKE 'INSERT INTO market_book_entry%'");
        } while ($waiting < 2 && 2 === count($running) && microtime(true) < $deadline);
        self::assertSame(2, $waiting, implode('', array_map(static fn (Process $worker): string => $worker->getErrorOutput(), $workers)));
        $this->a->commit();
        foreach ($workers as $worker) {
            self::assertSame(0, $worker->wait(), $worker->getErrorOutput());
        }
        $rows = $this->b->fetchFirstColumn('SELECT observed_at FROM market_book_entry WHERE account_id=?', [$this->userId]);
        self::assertCount(1, $rows);
        self::assertSame(strtotime('2026-12-17 14:05:02 UTC') * 1000, (int) $rows[0]);
    }

    public function testSimultaneousRepairQuotesSettleOnceAndReplayOnlyTheWinningCommand(): void
    {
        $time = '2026-12-17 14:05:00 UTC';
        $spawn = self::getContainer()->get(MovementData::class)->spawn();
        $ship = KrakenFleet::outfit($this->a, (int) $this->userId, $spawn, (int) strtotime($time) * 1000);
        $this->a->update('captain_ship_item', ['hull_damage' => 28, 'condition_revision' => 2], ['captain_id' => $ship->captainId, 'item_id' => 'hero-merchant']);
        $owner = [(string) $ship->userId, (string) $ship->captainId, $time];
        (new Process([PHP_BINARY, __DIR__.'/../dock-worker.php', ...$owner]))->mustRun();
        $first = [...$owner, 'first-venice-repair'];
        $second = [...$owner, 'second-venice-repair'];
        [$a, $b, $retryA, $retryB] = ParallelWorkers::run('repair-worker.php', [$first, $second, $first, $second]);
        self::assertSame($a, $retryA);
        self::assertSame($b, $retryB);
        self::assertEqualsCanonicalizing(['repair_changed', 'repaired'], [$a, $b]);
        self::assertSame(1, (int) $this->b->fetchOne("SELECT COUNT(*) FROM ledger_entry WHERE captain_id = ? AND counterparty = 'sink:repair' AND delta = -900", [$ship->captainId]));
        self::assertSame(1, (int) $this->b->fetchOne("SELECT COUNT(*) FROM captain_ship_item WHERE captain_id = ? AND item_id = 'hero-merchant' AND hull_damage = 19 AND condition_revision = 3", [$ship->captainId]));
    }

    public function testAWaitingCommandTimesOutRetriesAndThenSucceeds(): void
    {
        $this->runner($this->a)->run((int) $this->userId, new CreateCaptain(), self::createKey(), self::seed());
        $this->a->beginTransaction();
        $this->a->fetchOne('SELECT id FROM captain WHERE user_id = ? FOR UPDATE', [$this->userId]);

        $sleeps = 0;
        $started = microtime(true);
        $outcome = $this->runner($this->b)->withSleep(function (int $ms) use (&$sleeps): void {
            ++$sleeps;
            self::assertGreaterThanOrEqual(20, $ms);
            self::assertLessThanOrEqual(80, $ms);
            $this->a->commit();
        })->run((int) $this->userId, new SetGuide(false));

        self::assertSame(1, $sleeps, 'B timed out once, then A released the lock.');
        self::assertGreaterThanOrEqual(0.9, microtime(true) - $started, 'B waited for the lock first.');
        self::assertFalse($outcome->state->guideEnabled);
        self::assertSame(2, $outcome->state->revision);
    }

    public function testALockHeldThroughEveryAttemptAnswersBusy(): void
    {
        $this->runner($this->a)->run((int) $this->userId, new CreateCaptain(), self::createKey(), self::seed());
        $this->a->beginTransaction();
        $this->a->fetchOne('SELECT id FROM captain WHERE user_id = ? FOR UPDATE', [$this->userId]);

        $sleeps = 0;
        $started = microtime(true);
        try {
            $this->runner($this->b)->withSleep(static function () use (&$sleeps): void {
                ++$sleeps;
            })->run((int) $this->userId, new SetGuide(false));
            self::fail('B ran while A held the captain lock.');
        } catch (CommandAborted $e) {
            self::assertSame('busy', $e->errorCode);
            self::assertSame(503, $e->status);
            self::assertSame(1, $e->retryAfterSeconds);
        }
        self::assertSame(CaptainCommandRunner::MAX_ATTEMPTS - 1, $sleeps);
        self::assertGreaterThanOrEqual(CaptainCommandRunner::MAX_ATTEMPTS * 0.9, microtime(true) - $started);
        $this->a->rollBack();
        self::assertSame(1, (int) $this->a->fetchOne('SELECT guide_enabled FROM captain WHERE user_id = ?', [$this->userId]), 'Nothing written.');
    }

    public function testADuplicateCreationWaitsThenReplaysWithOneStartingGrant(): void
    {
        $this->a->beginTransaction();
        $first = $this->runner($this->a)->run((int) $this->userId, new CreateCaptain(), self::createKey(), self::seed());
        self::assertTrue($first->created);

        $second = $this->runner($this->b)->withSleep(function (): void {
            if ($this->a->isTransactionActive()) {
                $this->a->commit();
            }
        })->run((int) $this->userId, new CreateCaptain(), self::createKey(), self::seed());

        self::assertTrue($second->replayed);
        self::assertFalse($second->created);
        self::assertSame(30000, $second->state->purseMinor);
        self::assertSame(1, (int) $this->a->fetchOne('SELECT COUNT(*) FROM captain WHERE user_id = ?', [$this->userId]));
        self::assertSame(1, (int) $this->a->fetchOne('SELECT COUNT(*) FROM ledger_entry l JOIN captain c ON c.id = l.captain_id WHERE c.user_id = ?', [$this->userId]));
        self::assertSame(1, (int) $this->a->fetchOne('SELECT COUNT(*) FROM action_receipt r JOIN captain c ON c.id = r.captain_id WHERE c.user_id = ?', [$this->userId]));
    }

    public function testRetryWithAnOlderReadSnapshotStillSeesTheCommittedRefit(): void
    {
        $user = (int) $this->userId;
        $this->runner($this->a)->run($user, new CreateCaptain(), self::createKey(), self::seed());
        $key = CommandKey::of('refit-venice-retry', 'refit', ['port' => 'gn-3164603', 'commodity' => 'sweeps']);
        $refit = new class implements Command {
            public function name(): string
            {
                return 'refit';
            }

            public function decide(CaptainState $state, CaptainCatalog $catalog, int $nowMs): Effects
            {
                return (new Refits($catalog))->purchase($state, 'gn-3164603', 'sweeps', 5500);
            }
        };
        // A second tab can resolve its captain before the first transaction commits.
        $this->b->executeStatement('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ');
        $this->b->beginTransaction();
        self::assertNotNull((new CaptainStore($this->b))->activeId($user));
        $first = $this->runner($this->a)->run($user, $refit, $key);
        $second = $this->runner($this->b)->run($user, $refit, $key);
        $this->b->commit();

        self::assertTrue($second->replayed);
        self::assertSame($first->receipt, $second->receipt);
        self::assertSame(24500, $second->state->purseMinor);
        self::assertTrue($second->state->owns('sweeps'));
    }

    private function runner(Connection $c): CaptainCommandRunner
    {
        return new CaptainCommandRunner(new CaptainStore($c), Captains::catalog(), new Ledger($c), new NativeClock('UTC'), 1);
    }

    private static function createKey(): CommandKey
    {
        return CommandKey::of(CreateCaptain::KEY, 'create', []);
    }

    private static function seed(): CaptainSeed
    {
        return new CaptainSeed(Captains::LOOK, 'hero-merchant');
    }
}
