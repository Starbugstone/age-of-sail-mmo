<?php

declare(strict_types=1);

namespace App\Tests\Functional;

use App\Audit\AuditType;
use App\Captain\CaptainRoster;
use App\Economy\LedgerAudit;
use App\Entity\User;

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
        $this->save(['purse' => '400']);
        $this->db()->executeStatement("UPDATE action_receipt SET response = JSON_SET(response, '$.silverMinor', 1) WHERE command = 'admin_stores'");
        self::assertStringContainsString('invariant 5', implode(' ', static::getContainer()->get(LedgerAudit::class)->checkAll()));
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
        $this->client->request('POST', $this->page, ['_token' => $token, 'revision' => '0', 'purse' => '300', 'hold' => ['dragons' => '1']]);
        $this->client->followRedirect();
        self::assertSelectorTextContains('.notice.error', 'listed good');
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
        $this->client->request('GET', '/admin/users/'.$this->admin->getId().'/captains/'.$this->captain);
        self::assertResponseStatusCodeSame(404);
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
