<?php

declare(strict_types=1);

namespace App\Tests\Functional;

use App\Audit\AuditType;
use App\Captain\CaptainRoster;
use App\Economy\LedgerAudit;
use App\Entity\User;
use DAMA\DoctrineTestBundle\PHPUnit\SkipDatabaseRollback;
use Doctrine\DBAL\DriverManager;

/** An administrator sets a captain's silver and hold (docs/captains.md#silver-and-hold-set-by-an-administrator). */
final class CaptainStoresTest extends WebCase
{
    private const VENICE = 'gn-3164603';

    private User $player;
    private User $admin;
    private int $captain;
    private string $page;

    protected function setUp(): void
    {
        parent::setUp();
        $this->player = $this->user('Ann Mills');
        $this->admin = $this->user('Harbour Master', admin: true);
        $this->captain = static::getContainer()->get(CaptainRoster::class)->commission($this->player, 'Mary Read', self::VENICE);
        $this->page = '/admin/users/'.$this->player->getId().'/captains/'.$this->captain;
    }

    public function testSetsSilverAndCargoOfACaptainWhoHasNotTraded(): void
    {
        $this->client->loginUser($this->admin);
        $page = $this->client->request('GET', '/admin/users/'.$this->player->getId());
        $this->client->click($page->selectLink('Edit silver and hold of Mary Read')->link());
        self::assertInputValueSame('purse', '300.00');

        $this->save(['purse' => '1250.5', 'hold[grain]' => '40', 'hold[glass]' => '3']);
        self::assertSelectorTextContains('.notice.success', 'saved');
        self::assertInputValueSame('purse', '1250.50');
        self::assertInputValueSame('hold[grain]', '40');
        self::assertSame([125050, ['glass' => 3, 'grain' => 40]], $this->stores());

        $this->save(['purse' => '0', 'hold[grain]' => '15', 'hold[glass]' => '0']);
        self::assertSame([0, ['grain' => 15]], $this->stores());
        self::assertSame([], static::getContainer()->get(LedgerAudit::class)->checkAll());

        $context = json_decode((string) $this->db()->fetchOne('SELECT context FROM audit_event WHERE type = ? ORDER BY id LIMIT 1', [AuditType::ADMIN_CAPTAIN_STORES]), true);
        self::assertSame(['captain' => 'Mary Read', 'purse' => '300.00 silver → 1250.50 silver', 'hold' => 'glass 0 → 3, grain 0 → 40'], $context);

        $this->client->loginUser($this->player);
        $this->client->request('GET', '/account/captains/'.$this->captain);
        self::assertAnySelectorTextContains('td', 'Purse or hold changed by an administrator');
    }

    public function testTheLedgerAuditRefusesAnAdminLineThatItsReceiptDoesNotState(): void
    {
        $this->client->loginUser($this->admin);
        $this->client->request('GET', $this->page);
        $this->save(['purse' => '400', 'hold[grain]' => '5']);
        $audit = fn (): string => implode(' ', static::getContainer()->get(LedgerAudit::class)->checkAll());
        $stated = $this->db()->fetchOne("SELECT response FROM action_receipt WHERE command = 'admin_stores'");
        self::assertSame('', $audit());
        foreach (["JSON_SET(response, '$.silverMinor', 1)", "JSON_REMOVE(response, '$.silverMinor')", "JSON_SET(response, '$.purseMinor', 1)", "JSON_REMOVE(response, '$.purseMinor')", "JSON_SET(response, '$.\"good:grain\"', 6)", "JSON_REMOVE(response, '$.\"good:grain\"')"] as $corrupt) {
            $this->db()->executeStatement("UPDATE action_receipt SET response = $corrupt WHERE command = 'admin_stores'");
            self::assertStringContainsString('invariant 5', $audit(), $corrupt);
            $this->db()->update('action_receipt', ['response' => $stated], ['command' => 'admin_stores']);
        }
        self::assertSame('', $audit());

        // A change of cargo alone states the purse too.
        $this->save(['hold[grain]' => '5', 'hold[glass]' => '2']);
        self::assertSame('', $audit());
        $last = "WHERE command = 'admin_stores' ORDER BY id DESC LIMIT 1";
        $this->db()->executeStatement("UPDATE action_receipt SET response = JSON_SET(response, '$.purseMinor', 1) $last");
        self::assertStringContainsString('does not match its ledger lines', $audit());
        $this->db()->executeStatement("UPDATE action_receipt SET response = JSON_SET(response, '$.purseMinor', 40000) $last");
        self::assertSame('', $audit());
        $line = "FROM ledger_entry WHERE account = 'hold' AND asset = 'grain' AND counterparty = 'admin'";
        $row = $this->db()->fetchAssociative('SELECT * '.$line);
        self::assertIsArray($row);
        unset($row['id']);
        $this->db()->insert('ledger_entry', $row);
        self::assertStringContainsString('does not match its ledger lines', $audit());
        foreach ([$line, "FROM ledger_entry WHERE counterparty = 'admin'"] as $lines) {
            $this->db()->executeStatement('DELETE '.$lines);
            self::assertStringContainsString('does not match its ledger lines', $audit());
        }
    }

    public function testTheLedgerAuditAcceptsAChangeOfCargoForACaptainWhoBeganWithNothing(): void
    {
        $this->client->loginUser($this->player);
        $this->postJson('/api/v1/captain', ['look' => \App\Tests\Captains::LOOK]);
        self::assertResponseIsSuccessful();
        // As captains after the first were made before every captain had a starting purse.
        $this->db()->executeStatement("DELETE FROM ledger_entry WHERE captain_id = ? AND account = 'purse'", [$this->captain]);
        $this->db()->executeStatement('UPDATE captain SET purse_minor = 0 WHERE id = ?', [$this->captain]);
        $audit = static::getContainer()->get(LedgerAudit::class);
        self::assertSame([], $audit->checkAll());

        $this->client->loginUser($this->admin);
        $this->client->request('GET', $this->page);
        $this->save(['hold[grain]' => '5']);
        self::assertSame([0, ['grain' => 5]], $this->stores());
        self::assertSame([], $audit->checkAll());
    }

    public function testTheStartingPurseIsPaidOnceWhetherTheEditOrTheCaptainComesFirst(): void
    {
        $this->client->loginUser($this->admin);
        $this->client->request('GET', $this->page);
        $this->save([]);
        self::assertSelectorTextContains('.notice.success', 'Nothing to change');
        self::assertSame(0, (int) $this->db()->fetchOne('SELECT revision FROM captain WHERE id = ?', [$this->captain]));
        self::assertSame(0, (int) $this->db()->fetchOne('SELECT COUNT(*) FROM audit_event WHERE type = ?', [AuditType::ADMIN_CAPTAIN_STORES]));

        $this->save(['purse' => '100']);
        $this->client->loginUser($this->player);
        $this->postJson('/api/v1/captain', ['look' => \App\Tests\Captains::LOOK]);
        self::assertResponseIsSuccessful();
        self::assertSame([10000, []], $this->stores());
        self::assertSame(1, (int) $this->db()->fetchOne("SELECT COUNT(*) FROM action_receipt WHERE captain_id = ? AND command_id = 'server:create'", [$this->captain]));
        self::assertSame([], static::getContainer()->get(LedgerAudit::class)->checkAll());
    }

    public function testTheEventLogNamesEveryGoodOfALongEdit(): void
    {
        $this->client->loginUser($this->admin);
        $page = $this->client->request('GET', $this->page);
        $fields = $page->filter('input[name^="hold["]')->each(static fn ($input): string => (string) $input->attr('name'));
        self::assertGreaterThan(15, \count($fields));
        $this->save(array_fill_keys($fields, '1'));
        self::assertSelectorExists('.notice.success');
        $context = json_decode((string) $this->db()->fetchOne('SELECT context FROM audit_event WHERE type = ?', [AuditType::ADMIN_CAPTAIN_STORES]), true);
        self::assertIsArray($context);
        $log = implode(', ', array_filter($context, static fn (string $key): bool => str_starts_with($key, 'hold'), \ARRAY_FILTER_USE_KEY));
        self::assertSame(\count($fields), substr_count($log, ' 0 → 1'));
    }

    public function testTheShipSailsWithTheNewLoad(): void
    {
        $this->client->loginUser($this->player);
        $this->postJson('/api/v1/movement/join', ['sceneId' => 'sea:mediterranean', 'hullId' => 'hero-merchant']);
        self::assertResponseIsSuccessful();
        $actor = (int) $this->json()['plan']['actorId'];
        $load = fn (): int => (int) $this->db()->fetchOne('SELECT load_permille FROM movement_actor WHERE captain_id = ?', [$this->captain]);
        self::assertSame(0, $load());

        $this->client->loginUser($this->admin);
        $this->client->request('GET', $this->page);
        $this->save(['hold[grain]' => '1200']);
        self::assertSame(500, $load());

        $this->moveToIonian($actor);
        $this->client->loginUser($this->player);
        $this->postJson('/api/v1/movement/voyage', ['epoch' => 1, 'commandId' => 'stores-voyage-0001', 'waypoints' => [['x' => 220600, 'z' => -56410]]]);
        self::assertResponseIsSuccessful();
        $this->client->loginUser($this->admin);
        $this->client->request('GET', $this->page);
        $this->save(['hold[grain]' => '0']);
        self::assertSelectorExists('.notice.success');
        self::assertSame(0, $load());
        self::assertSame(0, (int) $this->db()->fetchOne('SELECT load_permille FROM movement_voyage WHERE actor_id = ?', [$actor]));
    }

    public function testAShipOnTrialBeforeTheFirstTradeIsLeftAlone(): void
    {
        $this->client->loginUser($this->player);
        $this->postJson('/api/v1/movement/join', ['sceneId' => 'sea:mediterranean', 'hullId' => 'lateen-coaster']);
        self::assertResponseIsSuccessful();
        $this->client->loginUser($this->admin);
        $this->client->request('GET', $this->page);
        $this->save(['hold[grain]' => '1200']);
        self::assertSelectorTextContains('.notice.error', 'trying out another ship');
        self::assertSame([0, []], $this->stores());
    }

    public function testAShipWhoseCourseCannotBeFollowedIsRefusedInWords(): void
    {
        $this->client->loginUser($this->player);
        $this->postJson('/api/v1/movement/join', ['sceneId' => 'sea:mediterranean', 'hullId' => 'hero-merchant']);
        $actor = (int) $this->json()['plan']['actorId'];
        $this->moveToIonian($actor);
        $this->postJson('/api/v1/movement/voyage', ['epoch' => 1, 'commandId' => 'stores-voyage-0002', 'waypoints' => [['x' => 220600, 'z' => -56410]]]);
        self::assertResponseIsSuccessful();
        $this->db()->executeStatement("UPDATE movement_actor SET hull_id = 'retired-hull', lease_until_ms = 1 WHERE id = ?", [$actor]);
        $this->db()->executeStatement("UPDATE movement_voyage SET hull_id = 'retired-hull' WHERE actor_id = ?", [$actor]);

        $this->client->loginUser($this->admin);
        $this->client->request('GET', $this->page);
        $this->save(['hold[grain]' => '12']);
        self::assertSelectorTextContains('.notice.error', 'Nothing was changed.');
        self::assertSame([0, []], $this->stores());
    }

    #[SkipDatabaseRollback]
    public function testKeepsWhatWasTypedWhenTheCaptainIsBusy(): void
    {
        $other = DriverManager::getConnection($this->db()->getParams());
        try {
            $this->client->loginUser($this->admin);
            $form = $this->client->request('GET', $this->page)->selectButton('Save silver and hold')->form(['purse' => '512.5', 'hold[grain]' => '7']);
            $other->beginTransaction();
            $other->fetchOne('SELECT id FROM captain WHERE id = ? FOR UPDATE', [$this->captain]);
            $this->client->submit($form);
            $other->rollBack();
            self::assertResponseStatusCodeSame(422);
            self::assertSelectorTextContains('.notice.error', 'busy');
            self::assertInputValueSame('purse', '512.50');
            self::assertInputValueSame('hold[grain]', '7');
            $this->save([]);
            self::assertSame([51250, ['grain' => 7]], $this->stores());
        } finally {
            if ($other->isTransactionActive()) {
                $other->rollBack();
            }
            $ids = [$this->admin->getId(), $this->player->getId()];
            $this->db()->executeStatement('DELETE FROM audit_event WHERE actor_id IN (?, ?) OR subject_id IN (?, ?)', [...$ids, ...$ids]);
            $this->db()->executeStatement('DELETE FROM user_account WHERE id IN (?, ?)', $ids);
        }
    }

    public function testAFormSentTwiceChangesTheCaptainOnceAndAStaleFormNever(): void
    {
        $this->client->loginUser($this->admin);
        $form = $this->client->request('GET', $this->page)->selectButton('Save silver and hold')->form();
        $form->setValues(['purse' => '500']);
        $this->client->submit($form);
        $this->client->submit($form);
        $this->client->followRedirect();
        self::assertSelectorExists('.notice.success');
        self::assertSame([50000, []], $this->stores());
        self::assertSame(1, (int) $this->db()->fetchOne("SELECT COUNT(*) FROM action_receipt WHERE command = 'admin_stores'"));

        $form->setValues(['purse' => '900']);
        $this->client->submit($form);
        $this->client->followRedirect();
        self::assertSelectorTextContains('.notice.error', 'has changed since');
        self::assertSame([50000, []], $this->stores());
    }

    public function testRefusesWhatACaptainCannotHold(): void
    {
        $this->client->loginUser($this->admin);
        foreach ([['purse' => '-1'], ['purse' => '1.234'], ['purse' => '99999999999'], ['hold[grain]' => '-1'], ['hold[grain]' => '1.5'], ['hold[grain]' => '1000000']] as $values) {
            $this->client->request('GET', $this->page);
            $this->save($values);
            self::assertSelectorExists('.notice.error', (string) json_encode($values));
        }
        $token = $this->client->getCrawler()->filter('input[name=_token]')->attr('value');
        foreach (['dragons', 0] as $good) {
            $this->client->request('POST', $this->page, ['_token' => $token, 'revision' => '0', 'purse' => '300', 'hold' => [$good => '1']]);
            $this->client->followRedirect();
            self::assertSelectorTextContains('.notice.error', 'listed good');
        }
        self::assertSame(0, (int) $this->db()->fetchOne('SELECT COUNT(*) FROM action_receipt WHERE captain_id = ? AND command <> ?', [$this->captain, 'commission']));
    }

    public function testOnlyAnAdministratorWithAFormOfThisCaptain(): void
    {
        $this->client->loginUser($this->player);
        $this->client->request('GET', $this->page);
        self::assertResponseStatusCodeSame(403);
        $this->client->request('POST', $this->page, ['purse' => '9999']);
        self::assertResponseStatusCodeSame(403);

        $this->client->loginUser($this->admin);
        $this->client->request('POST', $this->page, ['_token' => 'forged', 'revision' => '0', 'purse' => '9999']);
        self::assertResponseStatusCodeSame(403);
        $form = $this->client->request('GET', $this->page)->filter('input[name=_token]')->attr('value');
        $wrong = '/admin/users/'.$this->admin->getId().'/captains/'.$this->captain;
        $this->client->request('GET', $wrong);
        self::assertResponseStatusCodeSame(404);
        $this->client->request('POST', $wrong, ['_token' => $form, 'revision' => '0', 'purse' => '9999']);
        self::assertResponseStatusCodeSame(404);
        self::assertSame(0, (int) $this->db()->fetchOne("SELECT COUNT(*) FROM action_receipt WHERE command = 'admin_stores'"));
    }

    /** @param array<string, string> $values */
    private function save(array $values): void
    {
        $this->client->submit($this->client->getCrawler()->selectButton('Save silver and hold')->form()->setValues($values));
        self::assertResponseRedirects($this->page);
        $this->client->followRedirect();
    }

    /** @return array{int, array<string, int>} */
    private function stores(): array
    {
        return [
            (int) $this->db()->fetchOne('SELECT purse_minor FROM captain WHERE id = ?', [$this->captain]),
            array_map(intval(...), $this->db()->fetchAllKeyValue("SELECT commodity_id, units FROM captain_cargo WHERE captain_id = ? AND store = 'hold' ORDER BY commodity_id", [$this->captain])),
        ];
    }
}
