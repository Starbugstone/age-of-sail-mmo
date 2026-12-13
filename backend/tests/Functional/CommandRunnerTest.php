<?php

declare(strict_types=1);

namespace App\Tests\Functional;

use App\Captain\CaptainCatalog;
use App\Captain\CaptainService;
use App\Captain\CaptainState;
use App\Economy\CaptainCommandRunner;
use App\Economy\Command;
use App\Economy\CommandAborted;
use App\Economy\CommandKey;
use App\Economy\Effects;
use App\Economy\LedgerAudit;
use App\Economy\LedgerLine;
use App\Entity\User;
use App\Tests\Captains;
use App\Tests\Factory;
use Doctrine\DBAL\Connection;
use Symfony\Bundle\FrameworkBundle\Test\KernelTestCase;

/** The runner with a test command that writes a receipt and ledger lines, inside the test transaction. */
final class CommandRunnerTest extends KernelTestCase
{
    private CaptainCommandRunner $runner;
    private Connection $db;

    protected function setUp(): void
    {
        self::bootKernel();
        /** @var CaptainCommandRunner $runner */
        $runner = static::getContainer()->get(CaptainCommandRunner::class);
        $this->runner = $runner;
        /** @var Connection $db */
        $db = static::getContainer()->get('doctrine.dbal.default_connection');
        $this->db = $db;
    }

    protected function tearDown(): void
    {
        try {
            /** @var LedgerAudit $audit */
            $audit = static::getContainer()->get(LedgerAudit::class);
            self::assertSame([], $audit->checkAll());
        } finally {
            parent::tearDown();
        }
    }

    public function testReplayReturnsTheStoredReceiptAndAppliesOnce(): void
    {
        $user = $this->captain('Zheng Yi Sao');
        $key = CommandKey::of('3f2b8c1e-9d4a-4c6b-8e2f-1a2b3c4d5e6f', 'pay', ['amount' => 250]);

        $first = $this->runner->run((int) $user->getId(), self::pay(250), $key);
        self::assertNull($first->rejection);
        self::assertFalse($first->replayed);
        self::assertSame(30250, $first->state->purseMinor);
        self::assertSame(['amount' => 250, 'commandId' => '3f2b8c1e-9d4a-4c6b-8e2f-1a2b3c4d5e6f', 'kind' => 'create', 'revisionAfter' => 2], array_diff_key($first->receipt ?? [], ['appliedAtMs' => 0]));

        $again = $this->runner->run((int) $user->getId(), self::pay(250), $key);
        self::assertTrue($again->replayed);
        self::assertSame($first->receipt, $again->receipt);
        self::assertSame(30250, $again->state->purseMinor, 'Applied once.');
        self::assertSame(2, (int) $this->db->fetchOne('SELECT COUNT(*) FROM ledger_entry'));

        $conflict = $this->runner->run((int) $user->getId(), self::pay(999), CommandKey::of($key->commandId, 'pay', ['amount' => 999]));
        self::assertSame('idempotency_conflict', $conflict->rejection?->code);
        self::assertSame(30250, $conflict->state->purseMinor);

        $other = $this->captain('Rachel Wall');
        $theirs = $this->runner->run((int) $other->getId(), self::pay(250), $key);
        self::assertFalse($theirs->replayed, 'Keys belong to one captain.');
    }

    public function testRejectionAndOverdraftWriteNothing(): void
    {
        $user = $this->captain('Jacquotte Delahaye');
        $refused = $this->runner->run((int) $user->getId(), self::pay(-30001), CommandKey::of('aaaaaaaaaaaaaaaa', 'pay', ['amount' => -30001]));
        self::assertSame('balance_out_of_range', $refused->rejection?->code);
        self::assertSame(1, $refused->state->revision);
        self::assertSame(0, (int) $this->db->fetchOne("SELECT COUNT(*) FROM action_receipt WHERE command_id = 'aaaaaaaaaaaaaaaa'"));
    }

    public function testAFailureAfterTheFirstWritesRollsEverythingBack(): void
    {
        $user = $this->captain('Charlotte Badger');
        try {
            // Nets to zero, but the first line would take the purse below 0, which the ledger refuses mid-write.
            $this->runner->run((int) $user->getId(), new class implements Command {
                public function name(): string
                {
                    return 'swing';
                }

                public function decide(CaptainState $state, ?string $berth, CaptainCatalog $catalog, int $nowMs): Effects
                {
                    return new Effects(guideEnabled: false, receipt: [], ledger: [LedgerLine::silver(-50_000, 'test:out'), LedgerLine::silver(50_000, 'test:in')]);
                }
            }, CommandKey::of('bbbbbbbbbbbbbbbb', 'swing', []));
            self::fail('The ledger accepted a negative running balance.');
        } catch (\DomainException) {
        }
        self::assertSame(['revision' => 1, 'guide_enabled' => 1], array_map('intval', $this->db->fetchAssociative('SELECT revision, guide_enabled FROM captain WHERE user_id = ?', [$user->getId()]) ?: []));
        self::assertSame(0, (int) $this->db->fetchOne("SELECT COUNT(*) FROM action_receipt WHERE command_id = 'bbbbbbbbbbbbbbbb'"));
    }

    public function testNoCaptainAndSuspensionAreCheckedUnderTheLock(): void
    {
        $user = Factory::user(static::getContainer(), 'Sayyida al Hurra');
        try {
            $this->runner->run((int) $user->getId(), self::pay(1));
            self::fail('Ran without a captain.');
        } catch (CommandAborted $e) {
            self::assertSame('captain_missing', $e->errorCode);
        }

        $user = $this->captain('Ann Mills');
        // Suspended after the session was authenticated: the transaction re-reads the account.
        $this->db->executeStatement('UPDATE user_account SET suspended_at = UTC_TIMESTAMP() WHERE id = ?', [$user->getId()]);
        try {
            $this->runner->run((int) $user->getId(), self::pay(1), CommandKey::of('cccccccccccccccc', 'pay', ['amount' => 1]));
            self::fail('Ran for a suspended account.');
        } catch (CommandAborted $e) {
            self::assertSame('account_suspended', $e->errorCode);
            self::assertSame(403, $e->status);
        }
    }

    private function captain(string $name): User
    {
        $user = Factory::user(static::getContainer(), $name);
        /** @var CaptainService $captains */
        $captains = static::getContainer()->get(CaptainService::class);
        self::assertTrue($captains->create($user, Captains::LOOK)->created);

        return $user;
    }

    private static function pay(int $amount): Command
    {
        return new class($amount) implements Command {
            public function __construct(private readonly int $amount)
            {
            }

            /** An extra starting grant: the one silver source invariant 6 allows outside the market. */
            public function name(): string
            {
                return 'create';
            }

            public function decide(CaptainState $state, ?string $berth, CaptainCatalog $catalog, int $nowMs): Effects
            {
                return new Effects(purseDeltaMinor: $this->amount, receipt: ['amount' => $this->amount], ledger: [LedgerLine::silver($this->amount, 'grant:start')]);
            }
        };
    }
}
