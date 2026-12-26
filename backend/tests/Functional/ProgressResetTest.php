<?php

declare(strict_types=1);

namespace App\Tests\Functional;

use App\Account\ProgressReset;
use App\Audit\AuditType;
use App\Captain\CaptainRoster;
use App\Economy\LedgerAudit;
use App\Entity\User;
use App\Movement\Actor;
use App\Movement\MovementService;
use DAMA\DoctrineTestBundle\PHPUnit\SkipDatabaseRollback;
use Doctrine\DBAL\DriverManager;

/** An administrator resets a player's game progress (docs/captains.md#starting-over). */
final class ProgressResetTest extends WebCase
{
    private const VENICE = 'gn-3164603';

    private ?User $admin = null;

    public function testThePlayerStartsAgainLikeANewOne(): void
    {
        $player = $this->user('Anne Bonny');
        $other = $this->user('Mary Read');
        $captains = [];
        foreach ([[$player, 'Calico Jack', 'Black Bart'], [$other, 'Jack Rackham', 'Stede Bonnet']] as [$owner, $first, $second]) {
            $captains[(int) $owner->getId()] = $this->fleet($owner, $first, $second);
        }
        $id = (int) $player->getId();
        $before = $this->rows((int) $other->getId());
        self::assertSame(array_keys(ProgressReset::PROGRESS), array_keys(array_filter($this->rows($id))), 'The player has a row in every table a reset must empty.');
        self::assertNotContains(0, $before);
        $this->db()->update('user_account', ['captain_limit' => 5, 'market_name_hidden' => 1, 'sound_volume' => 35], ['id' => $id]);
        $kept = $this->account($id);

        $this->client->loginUser($player);
        $this->client->request('GET', '/api/v1/captains');
        self::assertCount(2, (array) $this->json()['captains']);
        $session = $this->client->getCookieJar()->all();

        $this->reset($player, 'wrong@example.test');
        self::assertSelectorTextContains('.notice.error', 'Type the account email address');
        self::assertNotContains(0, $this->rows($id), 'A wrong address changes nothing.');

        $this->reset($player, 'Anne.Bonny@example.test');
        self::assertSelectorTextContains('.notice.success', 'Game progress reset');
        self::assertSelectorTextContains('section[aria-labelledby="captains-h"]', 'No captain yet');
        self::assertSame([], array_filter($this->rows($id)));
        self::assertSame($before, $this->rows((int) $other->getId()), 'Another fleet keeps everything.');
        foreach (['action_receipt', 'ledger_entry'] as $table) {
            self::assertSame(0, (int) $this->db()->fetchOne("SELECT COUNT(*) FROM {$table} WHERE captain_id IN (?, ?)", $captains[$id]));
        }
        self::assertSame($kept, $this->account($id), 'The account and its settings stay.');
        self::assertSame([], static::getContainer()->get(LedgerAudit::class)->checkAll());
        $event = $this->db()->fetchAssociative('SELECT subject_id, context FROM audit_event WHERE type = ?', [AuditType::ADMIN_RESET_PROGRESS]);
        self::assertIsArray($event);
        self::assertSame($id, (int) $event['subject_id']);
        self::assertSame(['captains' => 2, 'names' => 'Calico Jack, Black Bart'], json_decode((string) $event['context'], true));

        // The open game tab is signed out.
        $this->client->getCookieJar()->clear();
        foreach ($session as $cookie) {
            $this->client->getCookieJar()->set($cookie);
        }
        $this->client->request('GET', '/api/v1/captains');
        self::assertResponseStatusCodeSame(401);

        // The player signs in with the same password, commissions a first captain for free under a
        // name the reset released, and the starting purse waits as for every new player.
        $this->client->getCookieJar()->clear();
        $this->postJson('/api/v1/auth/login', ['email' => 'anne.bonny@example.test', 'password' => 'correct horse battery']);
        self::assertResponseIsSuccessful();
        $this->client->request('GET', '/account');
        self::assertSelectorTextContains('main', 'Game progress reset by an administrator');
        $this->client->request('GET', '/account/captains');
        self::assertSelectorTextContains('#new-h', 'Commission your first captain');
        $this->client->submitForm('Commission', ['name' => 'Calico Jack', 'homePort' => self::VENICE]);
        self::assertResponseRedirects();
        $this->client->request('GET', '/api/v1/captain/inventory');
        self::assertResponseIsSuccessful();
        self::assertSame(30000, $this->json()['purse']);
        $this->postJson('/api/v1/movement/join', ['sceneId' => 'sea:mediterranean', 'hullId' => 'hero-merchant']);
        self::assertResponseIsSuccessful();
        self::assertSame(1, $this->json()['epoch']);
    }

    public function testAnAdministratorMayResetTheirOwnProgress(): void
    {
        $admin = $this->user('Harbour Master', admin: true);
        static::getContainer()->get(CaptainRoster::class)->ensureActive((int) $admin->getId());
        $this->client->loginUser($admin);
        $this->client->request('GET', '/admin/users/'.$admin->getId());
        $this->client->submitForm('Reset game progress', ['confirm_email' => $admin->getEmail()]);
        self::assertResponseRedirects('/admin/users/'.$admin->getId());
        $this->client->followRedirect();
        self::assertSelectorTextContains('.notice.success', 'Game progress reset');
        self::assertSame(0, (int) $this->db()->fetchOne('SELECT COUNT(*) FROM captain WHERE user_id = ?', [$admin->getId()]));
        self::assertSame('["ROLE_ADMIN"]', $this->db()->fetchOne('SELECT roles FROM user_account WHERE id = ?', [$admin->getId()]));
    }

    /** A new table that points at an account must be emptied by a reset or named as kept. */
    public function testEveryTableOfAnAccountIsResetOrKept(): void
    {
        $keys = $this->db()->fetchAllAssociative(
            'SELECT k.TABLE_NAME AS t, k.COLUMN_NAME AS c, k.REFERENCED_TABLE_NAME AS parent, r.DELETE_RULE AS rule
             FROM information_schema.KEY_COLUMN_USAGE k
             JOIN information_schema.REFERENTIAL_CONSTRAINTS r ON r.CONSTRAINT_SCHEMA = k.CONSTRAINT_SCHEMA AND r.TABLE_NAME = k.TABLE_NAME AND r.CONSTRAINT_NAME = k.CONSTRAINT_NAME
             WHERE k.TABLE_SCHEMA = DATABASE()',
        );
        $progress = $kept = [];
        foreach ($keys as $key) {
            if ('user_account' !== $key['parent']) {
                self::assertSame('CASCADE', $key['rule'], $key['t'].'.'.$key['c'].' must go with its '.$key['parent'].'.');
            } elseif (\in_array($key['t'], ProgressReset::KEPT, true)) {
                $kept[$key['t']] = true;
            } else {
                $progress[$key['t']] = $key['c'];
            }
        }
        self::assertEqualsCanonicalizing(ProgressReset::KEPT, array_keys($kept));
        $expected = ProgressReset::PROGRESS;
        ksort($expected);
        ksort($progress);
        self::assertSame($expected, $progress, 'Add the table to ProgressReset::PROGRESS or KEPT.');
    }

    /** Real commits and a second connection: a command that holds the captain makes the reset give up whole. */
    #[SkipDatabaseRollback]
    public function testABusyCaptainLeavesEverythingAsItWas(): void
    {
        $player = $this->user('Busy Captain');
        $admin = $this->user('Busy Harbour Master', admin: true);
        $id = (int) $player->getId();
        $command = DriverManager::getConnection($this->db()->getParams());
        try {
            $captain = static::getContainer()->get(CaptainRoster::class)->ensureActive($id);
            $this->fundBank($player, 700);
            $command->beginTransaction();
            $command->fetchOne('SELECT id FROM captain WHERE id = ? FOR UPDATE', [$captain]);

            $this->reset($player, $player->getEmail(), $admin);
            self::assertSelectorTextContains('.notice.error', 'nothing was reset');
            self::assertSame(700, (int) $this->db()->fetchOne('SELECT balance_minor FROM fleet_bank WHERE user_id = ?', [$id]), 'The bank, emptied before the wait, is back.');
            self::assertSame([$captain, 1], array_map('intval', (array) $this->db()->fetchNumeric('SELECT active_captain_id, session_version FROM user_account WHERE id = ?', [$id])));
            self::assertNotContains(AuditType::ADMIN_RESET_PROGRESS, $this->auditTypes());

            $command->rollBack();
            $this->reset($player, $player->getEmail(), $admin);
            self::assertSelectorExists('.notice.success');
            self::assertSame([], array_filter($this->rows($id)));
        } finally {
            if ($command->isTransactionActive()) {
                $command->rollBack();
            }
            $command->close();
            $this->db()->executeStatement('DELETE FROM audit_event WHERE actor_id = ? OR subject_id = ?', [$admin->getId(), $id]);
            $this->db()->executeStatement('DELETE FROM user_account WHERE id IN (?, ?)', [$admin->getId(), $id]);
        }
    }

    private function reset(User $user, string $confirm, ?User $admin = null): void
    {
        $this->client->getCookieJar()->clear();
        $this->client->loginUser($admin ?? $this->admin ??= $this->user('Harbour Master', admin: true));
        $this->client->request('GET', '/admin/users/'.$user->getId());
        $this->client->submitForm('Reset game progress', ['confirm_email' => $confirm]);
        self::assertResponseRedirects('/admin/users/'.$user->getId());
        $this->client->followRedirect();
    }

    /**
     * Two captains, one of them in Venice with a bank account, and a row in each table that hangs on the account.
     *
     * @return list<int> the captains
     */
    private function fleet(User $user, string $first, string $second): array
    {
        $id = (int) $user->getId();
        $roster = static::getContainer()->get(CaptainRoster::class);
        $a = $roster->commission($user, $first, self::VENICE);
        $this->depositFixture($user, $a);
        $b = $roster->commission($user, $second, self::VENICE);
        static::getContainer()->get(MovementService::class)->join(Actor::captain($id, $a), 'sea:mediterranean', 'hero-merchant');
        $db = $this->db();
        $db->insert('fleet_standing', ['user_id' => $id, 'reputation' => -30, 'paid' => 0, 'signal_sequence' => 1, 'applied_at_ms' => 0, 'recent' => '[]']);
        $db->insert('outpost_sighting', ['account_id' => $id, 'outpost_id' => 'test', 'observed_at' => 1, 'stock' => '{}']);
        $db->executeStatement("INSERT IGNORE INTO town_crisis (cycle, port_id, kind, goal, delivered, fleets, after_receipt) VALUES (1, ?, 'fever', 100, 20, 2, 0)", [self::VENICE]);
        $db->insert('town_crisis_help', ['cycle' => 1, 'user_id' => $id, 'units' => 10]);
        $db->insert('player_presence', ['user_id' => $id, 'scene_id' => 'sea:mediterranean', 'x' => 0, 'z' => 0, 'heading_deg' => 0, 'reported_at_ms' => 1, 'lease_until_ms' => 1, 'revision' => 1]);

        return [$a, $b];
    }

    /** @return array<string, int> */
    private function rows(int $user): array
    {
        $rows = [];
        foreach (ProgressReset::PROGRESS as $table => $column) {
            $rows[$table] = (int) $this->db()->fetchOne("SELECT COUNT(*) FROM {$table} WHERE {$column} = ?", [$user]);
        }

        return $rows;
    }

    /** @return array<string, mixed> the account row without what a reset or a sign-in changes */
    private function account(int $user): array
    {
        $row = $this->db()->fetchAssociative('SELECT * FROM user_account WHERE id = ?', [$user]);
        self::assertIsArray($row);

        return array_diff_key($row, ['active_captain_id' => 0, 'session_version' => 0, 'last_login_at' => 0]);
    }
}
