<?php

declare(strict_types=1);

namespace App\Tests\Functional;

use App\Captain\CaptainRefusal;
use App\Captain\CaptainRoster;
use App\Captain\CaptainStore;
use App\Economy\FleetBank;
use App\Economy\LedgerAudit;
use App\Market\MarketService;
use App\Movement\Actor;
use App\Movement\MovementService;
use App\World\WorldMap;
use DAMA\DoctrineTestBundle\PHPUnit\SkipDatabaseRollback;

final class BankTest extends WebCase
{
    private const VENICE = 'gn-3164603';
    private const JOIN = ['sceneId' => 'sea:mediterranean', 'hullId' => 'hero-merchant'];
    private const DEPOSIT = '/api/v1/bank/deposit';
    private const ORDER = ['epoch' => 1, 'commandId' => 'bank-command-0001', 'amountMinor' => 101];

    public function testBankRefusesGuestsSeaStaleHelmsOverdraftAndVoyages(): void
    {
        $this->postJson(self::DEPOSIT, self::ORDER);
        self::assertResponseStatusCodeSame(401);
        $this->client->loginUser($this->user('Banco'));
        $this->postJson('/api/v1/movement/join', self::JOIN);
        $actorId = $this->json()['plan']['actorId'];
        $this->postJson(self::DEPOSIT, self::ORDER);
        self::assertSame('dock_required', $this->errorCode());
        $this->postJson('/api/v1/movement/dock/'.self::VENICE, ['epoch' => 1]);
        self::assertResponseIsSuccessful();
        foreach ([0, -1, 1.5, '100', 1000000000001] as $amount) {
            $this->postJson(self::DEPOSIT, [...self::ORDER, 'amountMinor' => $amount]);
            self::assertResponseStatusCodeSame(422);
        }
        $this->postJson(self::DEPOSIT, [...self::ORDER, 'epoch' => 2]);
        self::assertSame('helm_required', $this->errorCode());
        $this->postJson(self::DEPOSIT, [...self::ORDER, 'amountMinor' => 30001]);
        self::assertSame('insufficient_balance', $this->errorCode());
        $this->postJson(self::DEPOSIT, self::ORDER);
        self::assertResponseIsSuccessful();
        $result = $this->json();
        $this->postJson(self::DEPOSIT, self::ORDER);
        self::assertSame($result, $this->json());
        $this->postJson(self::DEPOSIT, [...self::ORDER, 'amountMinor' => 102]);
        self::assertSame('idempotency_conflict', $this->errorCode());
        $order = [...self::ORDER, 'commandId' => 'bank-command-0002'];
        $this->postJson('/api/v1/bank/withdraw', $order);
        self::assertSame('bank_balance', $this->errorCode());
        $this->postJson('/api/v1/bank/withdraw', [...$order, 'amountMinor' => 100]);
        self::assertResponseIsSuccessful();
        self::assertSame(0, $this->json()['receipt']['balanceMinor']);
        self::assertSame(29999, $this->json()['receipt']['purseMinor']);
        $this->client->request('GET', '/api/v1/bank');
        self::assertResponseIsSuccessful();
        $statement = $this->json();
        self::assertIsInt($statement['serverTimeMs']);
        self::assertMatchesRegularExpression('/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}/', $statement['recent'][0]['created_at']);
        self::assertSame([], static::getContainer()->get(LedgerAudit::class)->checkAll());
        $this->db()->executeStatement("UPDATE fleet_bank_entry SET delta = -2 WHERE counterparty = 'sink:fee'");
        self::assertNotEmpty(static::getContainer()->get(LedgerAudit::class)->checkAll());
        $this->moveToIonian($actorId);
        $this->postJson('/api/v1/movement/voyage', ['epoch' => 1, 'commandId' => 'bank-voyage-0001', 'waypoints' => [['x' => 220600, 'z' => -56410]]]);
        self::assertResponseIsSuccessful();
        $this->postJson(self::DEPOSIT, [...self::ORDER, 'commandId' => 'bank-command-0003']);
        self::assertSame('helm_required', $this->errorCode());
    }

    public function testTwoFormsCannotCommissionAtAnUnseenPrice(): void
    {
        $user = $this->user('Concurrent fleet');
        $roster = static::getContainer()->get(CaptainRoster::class);
        $roster->commission($user, 'Admiral', self::VENICE);
        $this->fundBank($user, 150000);
        $this->client->loginUser($user);
        $forms = [];
        foreach (['First mate', 'Second mate'] as $name) {
            $page = $this->client->request('GET', '/account/captains');
            self::assertAnySelectorTextContains('p', 'Next captain free');
            self::assertAnySelectorTextContains('p', 'Every new captain starts with 300.00 silver.');
            $form = $page->filter('form[action="/account/captains"]')->form();
            self::assertSame('0', $form->getValues()['expectedCost']);
            $forms[] = $form->setValues(['name' => $name, 'homePort' => self::VENICE]);
        }
        $this->client->submit($forms[0]);
        self::assertResponseRedirects();
        $this->client->submit($forms[0]);
        self::assertResponseRedirects();
        $this->client->submit($forms[1]);
        self::assertResponseStatusCodeSame(422);
        self::assertSelectorTextContains('[role="alert"]', 'fee has changed');
        self::assertSame(150000, static::getContainer()->get(FleetBank::class)->balance((int) $user->getId()));
        self::assertSame(2, (int) $this->db()->fetchOne('SELECT COUNT(*) FROM captain WHERE user_id = ?', [$user->getId()]));
        foreach (['Third mate' => 100000, 'Fourth mate' => 50000] as $name => $left) {
            $page = $this->client->request('GET', '/account/captains');
            self::assertAnySelectorTextContains('p', 'Next captain 500.00 silver');
            $this->client->submit($page->filter('form[action="/account/captains"]')->form()->setValues(['name' => $name, 'homePort' => self::VENICE]));
            self::assertResponseRedirects();
            self::assertSame($left, static::getContainer()->get(FleetBank::class)->balance((int) $user->getId()));
        }
    }

    public function testBankAuditCatchesOpeningCreditAndMissingTail(): void
    {
        $user = $this->user('Balance checks');
        $this->client->loginUser($user);
        $this->postJson('/api/v1/movement/join', self::JOIN);
        $this->postJson('/api/v1/movement/dock/'.self::VENICE, ['epoch' => 1]);
        $audit = static::getContainer()->get(LedgerAudit::class);
        $this->fundBank($user, 0);
        self::assertSame([], $audit->checkAll());
        $this->postJson(self::DEPOSIT, self::ORDER);
        self::assertResponseIsSuccessful();
        self::assertSame([], $audit->checkAll());
        $where = ['user_id' => $user->getId()];
        $this->db()->executeStatement('UPDATE fleet_bank_entry SET balance_after = balance_after + 800 WHERE user_id = ?', [$user->getId()]);
        $this->db()->executeStatement('UPDATE fleet_bank SET balance_minor = balance_minor + 800 WHERE user_id = ?', [$user->getId()]);
        self::assertNotEmpty($audit->checkAll());
        $this->db()->executeStatement('UPDATE fleet_bank_entry SET balance_after = balance_after - 800 WHERE user_id = ?', [$user->getId()]);
        $this->db()->update('fleet_bank', ['balance_minor' => 101, 'revision' => 20], $where);
        self::assertStringContainsString('Unbalanced fleet bank', implode(' ', $audit->checkAll()));
    }

    public function testTheSecondCaptainIsFreeAndLeavesTheBankAlone(): void
    {
        $user = $this->user('Free fleet');
        $id = (int) $user->getId();
        $roster = static::getContainer()->get(CaptainRoster::class);
        $roster->commission($user, 'Flagship', self::VENICE);
        $commission = fn () => $roster->commission($user, 'Consort', self::VENICE, commandId: 'free-commission-01', expectedCost: 0);
        $second = $commission();
        self::assertSame($second, $commission());
        self::assertSame(2, (int) $this->db()->fetchOne('SELECT COUNT(*) FROM captain WHERE user_id = ?', [$id]));
        self::assertSame(0, (int) $this->db()->fetchOne('SELECT purse_minor FROM captain WHERE id = ?', [$second]));
        self::assertSame(0, static::getContainer()->get(FleetBank::class)->balance($id));
        self::assertSame(0, (int) $this->db()->fetchOne('SELECT COUNT(*) FROM fleet_bank_entry WHERE user_id = ?', [$id]));
        self::assertSame([], static::getContainer()->get(LedgerAudit::class)->checkAll());
    }

    public function testEachCaptainReceivesTheStartingSilverOnce(): void
    {
        $user = $this->user('Two grants');
        $id = (int) $user->getId();
        $roster = static::getContainer()->get(CaptainRoster::class);
        $admiral = $roster->commission($user, 'Purser', self::VENICE);
        $second = $roster->commission($user, 'Second purser', self::VENICE);
        $this->client->loginUser($user);
        // The silver is paid at a captain's first command.
        foreach ([$second, $admiral, $second] as $captain) {
            static::getContainer()->get(CaptainStore::class)->activate($id, $captain);
            $this->postJson('/api/v1/captain', ['look' => \App\Tests\Captains::LOOK]);
            self::assertResponseIsSuccessful();
            self::assertSame(30000, $this->json()['captain']['purseMinor']);
        }
        self::assertSame(60000, (int) $this->db()->fetchOne("SELECT SUM(l.delta) FROM ledger_entry l JOIN captain c ON c.id = l.captain_id WHERE c.user_id = ? AND l.account = 'purse'", [$id]));
        $this->expectException(CaptainRefusal::class);
        $roster->assertRetirable($id, $admiral);
    }

    public function testCommissionOnceAndKeepAdmiral(): void
    {
        $user = $this->user('First fleet');
        $roster = static::getContainer()->get(CaptainRoster::class);
        $a = $roster->commission($user, 'Forever', self::VENICE);
        $roster->commission($user, 'Second', self::VENICE);
        $commission = fn () => $roster->commission($user, 'Third', self::VENICE, commandId: 'paid-commission-01');
        try {
            $commission();
            self::fail('Empty bank');
        } catch (CaptainRefusal $e) {
            self::assertStringContainsString('500.00', $e->getMessage());
        }
        $this->fundBank($user, 50001);
        $b = $commission();
        self::assertSame($b, $commission());
        self::assertSame(1, static::getContainer()->get(FleetBank::class)->balance((int) $user->getId()));
        $this->client->loginUser($user);
        $this->postJson('/api/v1/movement/join', self::JOIN);
        $this->postJson('/api/v1/movement/dock/'.self::VENICE, ['epoch' => 1]);
        $this->postJson(self::DEPOSIT, [...self::ORDER, 'amountMinor' => 30001]);
        self::assertSame('insufficient_balance', $this->errorCode());
        $this->postJson('/api/v1/captain', ['look' => \App\Tests\Captains::LOOK]);
        self::assertResponseIsSuccessful();
        self::assertSame(30000, $this->json()['captain']['purseMinor']);
        $roster->assertRetirable((int) $user->getId(), $b);
        $this->expectException(CaptainRefusal::class);
        $roster->assertRetirable((int) $user->getId(), $a);
    }

    public function testNoCounterInMinorPort(): void
    {
        $user = $this->user('Minor port');
        $id = static::getContainer()->get(CaptainRoster::class)->ensureActive((int) $user->getId());
        foreach (static::getContainer()->get(WorldMap::class)->region()['settlements'] as $port) {
            if (2 === $port['rank']) {
                $this->db()->update('captain', ['home_port' => $port['id']], ['id' => $id]);
                $this->client->loginUser($user);
                $this->postJson('/api/v1/movement/join', self::JOIN);
                $this->postJson('/api/v1/movement/dock/'.$port['id'], ['epoch' => 1]);
                self::assertResponseIsSuccessful();
                $this->postJson(self::DEPOSIT, self::ORDER);
                self::assertSame('no_bank', $this->errorCode());

                return;
            }
        }
        self::fail('Missing minor port');
    }

    public function testBothFactionsBankAtEveryHomePort(): void
    {
        $c = static::getContainer();
        $roster = $c->get(CaptainRoster::class);
        $movement = $c->get(MovementService::class);
        $market = $c->get(MarketService::class);
        self::assertSame(1, $c->get(FleetBank::class)->portRank);
        self::assertCount(32, $roster->homePorts());
        foreach (['Pirate' => -50, 'Neutral' => 0, 'Merchant' => 50] as $name => $rep) {
            $user = $this->user($name);
            $uid = (int) $user->getId();
            $id = $roster->ensureActive($uid);
            $actor = Actor::captain($uid, $id);
            $this->db()->insert('fleet_standing', ['user_id' => $uid, 'reputation' => $rep, 'signal_sequence' => 1, 'paid' => 0, 'recent' => '[]', 'applied_at_ms' => 0]);
            foreach ($roster->homePorts() as $port) {
                $town = $port['id'];
                self::assertSame(1, $c->get(WorldMap::class)->settlement($town)['rank'] ?? null);
                $this->db()->delete('movement_actor', ['captain_id' => $id]);
                $this->db()->update('captain', ['home_port' => $town], ['id' => $id]);
                $movement->join($actor, 'sea:mediterranean', 'hero-merchant');
                $movement->dock($actor, 1, $town);
                $market->bank($uid, $id, 'deposit', 'deposit-at-'.$town, 101, 1);
                self::assertSame(0, $market->bank($uid, $id, 'withdraw', 'withdraw-at-'.$town, 100, 1)['balanceMinor']);
            }
        }
    }

    #[SkipDatabaseRollback]
    public function testConcurrentCaptainsCannotOverdraw(): void
    {
        $db = $this->db();
        $user = $this->user('Fleet race');
        $id = (int) $user->getId();
        try {
            $roster = static::getContainer()->get(CaptainRoster::class);
            $a = $roster->commission($user, 'Fleet first', 'gn-3164603');
            $this->fundBank($user, 101);
            $b = $roster->commission($user, 'Fleet second', 'gn-3164603');
            foreach ([$a, $b] as $captain) {
                static::getContainer()->get(MovementService::class)->join(Actor::captain($id, $captain), 'sea:mediterranean', 'hero-merchant');
                static::getContainer()->get(MovementService::class)->dock(Actor::captain($id, $captain), 1, self::VENICE);
            }
            $market = static::getContainer()->get(MarketService::class);
            $db->beginTransaction();
            $market->bank($id, $a, 'withdraw', 'bank-race-first-01', 100, 1);
            $worker = <<<'WORKER'
                require 'tests/bootstrap.php';
                $kernel = new App\Kernel('test', true);
                $kernel->boot();
                $container = $kernel->getContainer()->get('test.service_container');
                echo $container->get('doctrine.dbal.default_connection')->fetchOne('SELECT CONNECTION_ID()'), "\n";
                try {
                    $container->get(App\Market\MarketService::class)->bank((int) $argv[1], (int) $argv[2], 'withdraw', 'bank-race-second-2', 100, 1);
                } catch (App\Market\MarketRefusal $e) {
                    echo $e->reason;
                }
                WORKER;
            $process = proc_open([PHP_BINARY, '-r', $worker, (string) $id, (string) $b], [1 => ['pipe', 'w']], $pipes);
            self::assertIsResource($process);
            try {
                $connection = (int) fgets($pipes[1]);
                $until = microtime(true) + 1;
                do {
                    $query = $db->fetchOne('SELECT INFO FROM information_schema.PROCESSLIST WHERE ID = ?', [$connection]);
                    if (str_contains((string) $query, 'fleet_bank')) {
                        break;
                    }
                    usleep(1000);
                } while (microtime(true) < $until);
                self::assertStringContainsString('fleet_bank', (string) $query);
                $db->commit();
                self::assertSame('bank_balance', stream_get_contents($pipes[1]));
            } finally {
                fclose($pipes[1]);
                proc_close($process);
            }
            $balance = static::getContainer()->get(FleetBank::class)->balance($id);
            self::assertSame(0, $balance);
            $purses = (int) $db->fetchOne('SELECT SUM(purse_minor) FROM captain WHERE user_id = ?', [$id]);
            $fees = (int) $db->fetchOne("SELECT -SUM(delta) FROM fleet_bank_entry WHERE user_id = ? AND counterparty = 'sink:fee'", [$id]);
            self::assertSame(30101, $balance + $purses + $fees);
        } finally {
            if ($db->isTransactionActive()) {
                $db->rollBack();
            }
            $db->delete('audit_event', ['subject_id' => $id]);
            $db->delete('user_account', ['id' => $id]);
        }
    }
}
