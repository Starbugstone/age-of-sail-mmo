<?php

declare(strict_types=1);

namespace App\Tests\Functional;

use App\Audit\AuditType;

final class GuestPlayTest extends WebCase
{
    public function testGuestPlayIsOnByDefault(): void
    {
        self::assertSame(0, (int) $this->db()->fetchOne('SELECT COUNT(*) FROM game_setting'));

        $this->client->request('GET', '/api/v1/auth/session');
        self::assertResponseIsSuccessful();
        self::assertSame(['authenticated' => false, 'guestPlay' => true], $this->json());

        $this->client->loginUser($this->user('Grace Omalley'));
        $this->client->request('GET', '/api/v1/auth/session');
        self::assertResponseIsSuccessful();
        self::assertTrue($this->json()['authenticated']);
        self::assertTrue($this->json()['guestPlay']);

        $this->client->loginUser($this->user('Harbour Master', admin: true));
        $this->client->request('GET', '/admin/settings');
        self::assertResponseIsSuccessful();
        self::assertSelectorTextContains('#guest-play-h + p + dl', 'On');
        self::assertSelectorTextContains('#guest-play-h + p + dl', 'Never changed (default: on)');
        self::assertCheckboxChecked('guest_play', 'on');
    }

    public function testAdminTurnsGuestPlayOffAndOnAgain(): void
    {
        $admin = $this->user('Harbour Master', admin: true);
        $this->client->loginUser($admin);

        $this->client->request('GET', '/admin');
        self::assertSelectorExists('nav a[href="/admin/settings"]');
        self::assertSelectorTextContains('main', 'Guest play');

        $this->submitGuestPlay('off');
        self::assertResponseRedirects('/admin/settings');
        $this->client->followRedirect();
        self::assertSelectorTextContains('.notice.success', 'Guest play is off.');
        self::assertSelectorTextContains('#guest-play-h + p + dl', 'Off');
        self::assertSelectorTextContains('#guest-play-h + p + dl', 'by Harbour Master');
        self::assertCheckboxChecked('guest_play', 'off');

        $this->client->request('GET', '/api/v1/auth/session');
        self::assertTrue($this->json()['authenticated']);
        self::assertFalse($this->json()['guestPlay']);

        $this->client->restart();
        $this->client->request('GET', '/api/v1/auth/session');
        self::assertResponseIsSuccessful();
        self::assertSame(['authenticated' => false, 'guestPlay' => false], $this->json());

        $this->client->loginUser($admin);
        $this->submitGuestPlay('on');
        self::assertResponseRedirects('/admin/settings');
        $this->client->restart();
        $this->client->request('GET', '/api/v1/auth/session');
        self::assertSame(['authenticated' => false, 'guestPlay' => true], $this->json());

        $rows = $this->db()->fetchAllAssociative('SELECT type, actor_id, subject_id, context FROM audit_event WHERE type LIKE ? ORDER BY id', ['settings.%']);
        self::assertCount(2, $rows);
        foreach ($rows as $row) {
            self::assertSame(AuditType::SETTINGS_GUEST_PLAY, $row['type']);
            self::assertSame($admin->getId(), (int) $row['actor_id']);
            self::assertNull($row['subject_id']);
        }
        self::assertSame(['old' => 'on', 'new' => 'off'], json_decode((string) $rows[0]['context'], true));
        self::assertSame(['old' => 'off', 'new' => 'on'], json_decode((string) $rows[1]['context'], true));

        $stored = $this->db()->fetchAssociative('SELECT value, updated_by_id FROM game_setting WHERE name = ?', ['guest_play']);
        self::assertSame(['value' => '1', 'updated_by_id' => $admin->getId()], ['value' => $stored['value'] ?? null, 'updated_by_id' => (int) ($stored['updated_by_id'] ?? 0)]);

        $this->client->loginUser($admin);
        $this->client->request('GET', '/admin/logs?group=settings');
        self::assertResponseIsSuccessful();
        self::assertSelectorTextContains('table', 'settings.guest_play');
    }

    public function testSettingTheCurrentValueWritesNothing(): void
    {
        $this->client->loginUser($this->user('Harbour Master', admin: true));
        $this->submitGuestPlay('on');
        self::assertResponseRedirects('/admin/settings');
        $this->client->followRedirect();
        self::assertSelectorTextContains('.notice.success', 'Guest play was already on.');
        self::assertSame(0, (int) $this->db()->fetchOne('SELECT COUNT(*) FROM game_setting'));
        self::assertNotContains(AuditType::SETTINGS_GUEST_PLAY, $this->auditTypes());
    }

    public function testTheFormTokenIsRequired(): void
    {
        $this->client->loginUser($this->user('Harbour Master', admin: true));
        $this->client->request('GET', '/admin/settings');

        $this->client->request('POST', '/admin/settings/guest-play', ['guest_play' => 'off']);
        self::assertResponseStatusCodeSame(403);
        $this->client->request('POST', '/admin/settings/guest-play', ['guest_play' => 'off', '_token' => 'forged']);
        self::assertResponseStatusCodeSame(403);

        self::assertSame(0, (int) $this->db()->fetchOne('SELECT COUNT(*) FROM game_setting'));
        self::assertNotContains(AuditType::SETTINGS_GUEST_PLAY, $this->auditTypes());
        $this->client->request('GET', '/api/v1/auth/session');
        self::assertTrue($this->json()['guestPlay']);
    }

    public function testAnUnknownValueIsRefused(): void
    {
        $this->client->loginUser($this->user('Harbour Master', admin: true));
        $this->submitGuestPlay('maybe');
        self::assertResponseStatusCodeSame(400);
        self::assertSame(0, (int) $this->db()->fetchOne('SELECT COUNT(*) FROM game_setting'));
    }

    public function testPlayersAndAnonymousVisitorsAreRefused(): void
    {
        $this->client->request('GET', '/admin/settings');
        self::assertResponseRedirects('/login');
        $this->client->request('POST', '/admin/settings/guest-play', ['guest_play' => 'off', '_token' => 'x']);
        self::assertResponseRedirects('/login');

        $this->client->loginUser($this->user('Plain Sailor'));
        $this->client->request('GET', '/admin/settings');
        self::assertResponseStatusCodeSame(403);
        $this->client->request('POST', '/admin/settings/guest-play', ['guest_play' => 'off', '_token' => 'x']);
        self::assertResponseStatusCodeSame(403);

        self::assertSame(0, (int) $this->db()->fetchOne('SELECT COUNT(*) FROM game_setting'));
        self::assertNotContains(AuditType::SETTINGS_GUEST_PLAY, $this->auditTypes());
    }

    /** Submits the form of the settings page with a valid token. */
    private function submitGuestPlay(string $value): void
    {
        $crawler = $this->client->request('GET', '/admin/settings');
        self::assertResponseIsSuccessful();
        $form = $crawler->selectButton('Save guest play')->form();
        $this->client->request('POST', $form->getUri(), ['guest_play' => $value, '_token' => (string) ($form->getValues()['_token'] ?? '')]);
    }
}
