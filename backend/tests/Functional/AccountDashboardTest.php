<?php

declare(strict_types=1);

namespace App\Tests\Functional;

use App\Audit\AuditLog;
use App\Audit\AuditType;
use App\Entity\User;
use App\Http\RateLimits;
use App\Tests\Factory;
use Doctrine\ORM\EntityManagerInterface;
use Symfony\Component\BrowserKit\Cookie;

final class AccountDashboardTest extends WebCase
{
    private const NEW_PASSWORD = 'a brand new passphrase';

    public function testAccountPagesRequireSignIn(): void
    {
        foreach ([['GET', '/account'], ['GET', '/account/password'], ['POST', '/account/password'], ['POST', '/account/sessions/end']] as [$method, $uri]) {
            $this->client->request($method, $uri);
            self::assertResponseRedirects('/login', null, $method.' '.$uri);
        }
    }

    public function testDashboardShowsTheAccountAndThePlayLink(): void
    {
        $this->user('Mary Read');
        $this->signIn('Mary Read');
        $crawler = $this->client->request('GET', '/account');
        self::assertResponseIsSuccessful();
        self::assertSelectorTextContains('h1', 'Captain Mary Read');
        self::assertSame('Play', $crawler->filter('a.button[href="/"]')->text());
        $facts = $crawler->filter('dl.facts')->text();
        self::assertStringContainsString('mary.read@example.test', $facts);
        self::assertStringContainsString('Active', $facts);
        self::assertStringContainsString('1 December 2026', $facts);
        self::assertMatchesRegularExpression('/Last sign-in\s*\d{4}-\d{2}-\d{2} \d{2}:\d{2} UTC/', $facts);
        self::assertSelectorNotExists('a[href="/admin"]');
        self::assertSelectorTextContains('#captain-h + p', 'Start the game to commission your captain.');
        self::assertSelectorTextContains('#activity-h + .table-wrap', 'Signed in on the website');
    }

    public function testDashboardShowsOnlyTheSignedInCaptain(): void
    {
        $this->client->loginUser($this->user('Anne Bonny'));
        $this->postJson('/api/v1/captain', ['look' => \App\Tests\Captains::LOOK]);
        $this->db()->executeStatement('UPDATE captain_berth_claim SET departed_at_ms = departed_at_ms - 600000');
        $this->postJson('/api/v1/captain/berth', ['action' => 'dock', 'settlementId' => 'velastra']);
        $this->postJson('/api/v1/economy/trades', ['commandId' => 'dashboard-buy-0001', 'settlementId' => 'velastra', 'side' => 'buy', 'commodityId' => 'olive-oil', 'quantity' => 40]);
        $this->postJson('/api/v1/economy/transfers', ['commandId' => 'dashboard-store-001', 'direction' => 'deposit', 'commodityId' => 'olive-oil', 'quantity' => 10]);
        self::assertResponseIsSuccessful();

        $crawler = $this->client->request('GET', '/account');
        self::assertResponseIsSuccessful();
        $section = $crawler->filter('section[aria-labelledby="captain-h"]')->text();
        self::assertStringContainsString('228.00 silver', $section);
        self::assertStringContainsString('Two-masted merchant brig, hold of 120 000 kg', $section);
        self::assertStringContainsString('Docked at Velastra', $section);
        self::assertStringContainsString('reported by your game client (interim)', $section);
        self::assertStringContainsString('1 800 of 120 000 kg used', $section);
        self::assertStringContainsString('1 of 18 slots used', $section);
        self::assertStringContainsString('Bought 40 olive oil at Velastra', $section);
        self::assertStringContainsString('Stored 10 olive oil', $section);
        self::assertStringContainsString('Captain commissioned', $section);
        self::assertStringContainsString('−72.00 silver', $section);

        $this->client->loginUser($this->user('Jack Rackham'));
        $crawler = $this->client->request('GET', '/account');
        $section = $crawler->filter('section[aria-labelledby="captain-h"]')->text();
        self::assertStringContainsString('Start the game to commission your captain.', $section);
        self::assertStringNotContainsString('olive', $section, 'Another player\'s captain never appears.');
        self::assertStringNotContainsString('silver', $section);
    }

    public function testAdministratorSeesTheAdminPanelLink(): void
    {
        $this->client->loginUser($this->user('Harbour Master', admin: true));
        $this->client->request('GET', '/account');
        self::assertSelectorExists('a[href="/admin"]');
        self::assertSelectorTextContains('dl.facts', 'Admin');
    }

    public function testActivityListsOnlyThisAccountWithoutAddresses(): void
    {
        $this->user('Anne Bonny');
        $this->user('Jack Rackham');
        $this->postJson('/api/v1/auth/login', ['email' => 'anne.bonny@example.test', 'password' => 'wrong password!'], ['REMOTE_ADDR' => '203.0.113.7']);
        self::assertResponseStatusCodeSame(401);
        $this->postJson('/api/v1/auth/login', ['email' => 'jack.rackham@example.test', 'password' => 'wrong password!'], ['REMOTE_ADDR' => '198.51.100.9']);
        $this->postJson('/api/v1/auth/login', ['email' => 'jack.rackham@example.test', 'password' => Factory::PASSWORD], ['REMOTE_ADDR' => '198.51.100.9']);
        self::assertResponseIsSuccessful();
        $this->postJson('/api/v1/auth/logout', []);
        $this->postJson('/api/v1/auth/login', ['email' => 'anne.bonny@example.test', 'password' => Factory::PASSWORD], ['REMOTE_ADDR' => '203.0.113.7']);
        self::assertResponseIsSuccessful();

        $crawler = $this->client->request('GET', '/account');
        self::assertResponseIsSuccessful();
        $rows = $crawler->filter('#activity-h + .table-wrap tbody tr')->each(static fn ($row): string => $row->filter('td')->last()->text());
        self::assertSame(['Signed in from the game', 'Failed sign-in attempt'], $rows);
        $page = (string) $this->client->getResponse()->getContent();
        foreach (['Jack Rackham', 'jack.rackham', '203.0.113', '198.51.100', 'invalid_credentials', 'main:json'] as $private) {
            self::assertStringNotContainsString($private, $page);
        }
    }

    public function testActivityIsBoundedAndSkipsEventsNotMeantForPlayers(): void
    {
        $user = $this->user('Zheng Yi Sao');
        $admin = $this->user('Harbour Master', admin: true);
        /** @var AuditLog $audit */
        $audit = static::getContainer()->get(AuditLog::class);
        $audit->recordNow(AuditType::ADMIN_SUSPEND, $admin, $user, ['reason' => 'a private note']);
        $audit->recordNow(AuditType::PRESENCE_REJECTED, $user, $user);
        for ($i = 0; $i < 12; ++$i) {
            $audit->recordNow(AuditType::LOGIN_SUCCESS, $user, $user);
        }

        $this->client->loginUser($user);
        $crawler = $this->client->request('GET', '/account');
        self::assertCount(10, $crawler->filter('#activity-h + .table-wrap tbody tr'));

        $this->client->loginUser($admin);
        $this->client->request('GET', '/account');
        $page = (string) $this->client->getResponse()->getContent();
        self::assertStringContainsString('No activity recorded yet.', $page, 'An action on another account is not the administrator\'s own activity.');
        self::assertStringNotContainsString('Zheng Yi Sao', $page);
    }

    public function testSuspensionAppearsWithoutTheAdministratorOrTheReason(): void
    {
        $user = $this->user('Zheng Yi Sao');
        /** @var AuditLog $audit */
        $audit = static::getContainer()->get(AuditLog::class);
        $audit->recordNow(AuditType::ADMIN_UNSUSPEND, $this->user('Harbour Master', admin: true), $user, ['reason' => 'a private note']);
        $audit->recordNow(AuditType::PRESENCE_REJECTED, $user, $user);

        $this->client->loginUser($user);
        $crawler = $this->client->request('GET', '/account');
        self::assertSame('Suspension lifted by an administrator', $crawler->filter('#activity-h + .table-wrap tbody td')->last()->text());
        self::assertCount(1, $crawler->filter('#activity-h + .table-wrap tbody tr'));
        $page = (string) $this->client->getResponse()->getContent();
        self::assertStringNotContainsString('Harbour Master', $page);
        self::assertStringNotContainsString('a private note', $page);
    }

    public function testChangingThePasswordKeepsThisSessionAndEndsTheOthers(): void
    {
        $this->user('Jean Bart');
        $this->signIn('Jean Bart');
        $otherDevice = $this->takeSession();
        $this->signIn('Jean Bart');

        $crawler = $this->client->request('GET', '/account/password');
        self::assertResponseIsSuccessful();
        $this->client->submit($crawler->selectButton('Save password')->form(), ['currentPassword' => Factory::PASSWORD, 'password' => self::NEW_PASSWORD]);
        self::assertResponseRedirects('/account', 303);
        $this->client->followRedirect();
        self::assertResponseIsSuccessful();
        self::assertSelectorTextContains('.notice.success', 'Password changed');
        $this->client->request('GET', '/account');
        self::assertResponseIsSuccessful();
        self::assertSelectorTextContains('#activity-h + .table-wrap', 'Password changed');
        self::assertContains(AuditType::PASSWORD_CHANGED, $this->auditTypes());

        $this->useSession($otherDevice);
        $this->client->request('GET', '/account');
        self::assertResponseRedirects('/login');

        $this->postJson('/api/v1/auth/login', ['email' => 'jean.bart@example.test', 'password' => Factory::PASSWORD]);
        self::assertResponseStatusCodeSame(401);
        $this->postJson('/api/v1/auth/login', ['email' => 'jean.bart@example.test', 'password' => self::NEW_PASSWORD]);
        self::assertResponseIsSuccessful();
    }

    public function testWrongCurrentPasswordOrWeakNewPasswordChangesNothing(): void
    {
        $user = $this->user('Grace O Malley');
        $this->client->loginUser($user);
        $crawler = $this->client->request('GET', '/account/password');
        $form = $crawler->selectButton('Save password')->form();

        $this->client->submit($form, ['currentPassword' => 'not the password', 'password' => self::NEW_PASSWORD]);
        self::assertResponseStatusCodeSame(422);
        self::assertSelectorExists('input[name=currentPassword][aria-invalid=true]');
        self::assertSelectorTextContains('#currentPassword-error', 'current password is not correct');
        self::assertSame([AuditType::PASSWORD_CHANGE_FAILED], $this->auditTypes());

        $this->client->submit($form, ['currentPassword' => Factory::PASSWORD, 'password' => 'short']);
        self::assertResponseStatusCodeSame(422);
        self::assertSelectorExists('#password-error');

        self::assertSame(1, $this->sessionVersion($user));
        $this->client->request('GET', '/account');
        self::assertResponseIsSuccessful();
        $this->postJson('/api/v1/auth/login', ['email' => 'grace.o.malley@example.test', 'password' => Factory::PASSWORD]);
        self::assertResponseIsSuccessful();
    }

    public function testAccountFormsNeedTheirCsrfToken(): void
    {
        $user = $this->user('Ching Shih');
        $this->client->loginUser($user);
        $this->client->request('POST', '/account/password', ['currentPassword' => Factory::PASSWORD, 'password' => self::NEW_PASSWORD]);
        self::assertResponseStatusCodeSame(403);
        $this->client->request('POST', '/account/password', ['currentPassword' => Factory::PASSWORD, 'password' => self::NEW_PASSWORD, '_token' => 'forged']);
        self::assertResponseStatusCodeSame(403);
        $this->client->request('POST', '/account/sessions/end');
        self::assertResponseStatusCodeSame(403);

        self::assertSame(1, $this->sessionVersion($user));
        self::assertSame([], $this->auditTypes());
        $this->postJson('/api/v1/auth/login', ['email' => 'ching.shih@example.test', 'password' => Factory::PASSWORD]);
        self::assertResponseIsSuccessful();
    }

    public function testPasswordChangeIsRateLimited(): void
    {
        $user = $this->user('Black Bart');
        $this->client->loginUser($user);
        $crawler = $this->client->request('GET', '/account/password');
        $form = $crawler->selectButton('Save password')->form();

        // The test cache is an in-memory array that the kernel empties before every request
        // after its first. Use up the limit in a fresh kernel, then send the one request.
        $this->client->disableReboot();
        $kernel = $this->client->getKernel();
        $kernel->shutdown();
        $kernel->boot();
        /** @var RateLimits $limits */
        $limits = static::getContainer()->get(RateLimits::class);
        for ($i = 0; $i < 5; ++$i) {
            $limits->passwordChange((int) $user->getId());
        }

        $this->client->submit($form, ['currentPassword' => Factory::PASSWORD, 'password' => self::NEW_PASSWORD]);
        self::assertResponseStatusCodeSame(429);
        self::assertSelectorTextContains('.notice.error', 'Too many attempts');
        self::assertSame(1, $this->sessionVersion($user));
        self::assertSame([], $this->auditTypes());
    }

    public function testSignOutOnAllDevicesEndsEverySession(): void
    {
        $user = $this->user('Mary Read');
        $this->signIn('Mary Read');
        $otherDevice = $this->takeSession();
        $this->signIn('Mary Read');

        $crawler = $this->client->request('GET', '/account');
        $this->client->submit($crawler->selectButton('Sign out on all devices')->form());
        self::assertResponseRedirects('/login', 303);
        $this->client->followRedirect();
        self::assertSelectorTextContains('.notice.success', 'signed out on all devices');
        $this->client->request('GET', '/account');
        self::assertResponseRedirects('/login');

        $this->useSession($otherDevice);
        $this->client->request('GET', '/account');
        self::assertResponseRedirects('/login');

        self::assertSame(2, $this->sessionVersion($user));
        self::assertSame([AuditType::SESSIONS_ENDED, AuditType::LOGOUT], \array_slice($this->auditTypes(), -2));
    }

    private function signIn(string $name): void
    {
        $crawler = $this->client->request('GET', '/login');
        $this->client->submit($crawler->selectButton('Sign in')->form(), ['email' => strtolower(str_replace(' ', '.', $name)).'@example.test', 'password' => Factory::PASSWORD]);
        self::assertResponseRedirects('/account');
    }

    /**
     * Removes the browser's cookies and returns them, as if the next requests came from another device.
     *
     * @return list<Cookie>
     */
    private function takeSession(): array
    {
        $cookies = array_values($this->client->getCookieJar()->all());
        self::assertNotSame([], $cookies);
        $this->client->getCookieJar()->clear();

        return $cookies;
    }

    /** @param list<Cookie> $cookies */
    private function useSession(array $cookies): void
    {
        $this->client->getCookieJar()->clear();
        foreach ($cookies as $cookie) {
            $this->client->getCookieJar()->set($cookie);
        }
    }

    private function sessionVersion(User $user): int
    {
        /** @var EntityManagerInterface $em */
        $em = static::getContainer()->get(EntityManagerInterface::class);
        $em->clear();
        $fresh = $em->find(User::class, $user->getId());
        self::assertInstanceOf(User::class, $fresh);

        return $fresh->getSessionVersion();
    }
}
