<?php

declare(strict_types=1);

namespace App\Tests\Functional;

use App\Audit\AuditType;
use App\Entity\User;
use Doctrine\ORM\EntityManagerInterface;

final class AdminTest extends WebCase
{
    public function testPlayersCannotOpenTheAdminPanel(): void
    {
        $this->client->request('GET', '/admin');
        self::assertResponseRedirects('/login');

        $this->client->loginUser($this->user('Plain Sailor'));
        foreach (['/admin', '/admin/users', '/admin/logs', '/admin/world', '/admin/world/players.json'] as $uri) {
            $this->client->request('GET', $uri);
            self::assertResponseStatusCodeSame(403, $uri);
        }
    }

    public function testPagesRender(): void
    {
        $admin = $this->user('Harbour Master', admin: true);
        $player = $this->user('Ann Mills');
        $this->client->loginUser($admin);

        $this->client->request('GET', '/admin');
        self::assertResponseIsSuccessful();
        self::assertSelectorTextContains('h1', 'Overview');
        self::assertSelectorExists('.tile.hero');

        $this->client->request('GET', '/admin/users?q=ann&filter=all');
        self::assertResponseIsSuccessful();
        self::assertSelectorTextContains('table', 'Ann Mills');
        self::assertSelectorTextNotContains('table', 'Harbour Master');

        $this->client->request('GET', '/admin/users?filter=admin');
        self::assertSelectorTextContains('table', 'Harbour Master');

        $this->client->request('GET', '/admin/users/'.$player->getId());
        self::assertResponseIsSuccessful();
        self::assertSelectorTextContains('h1', 'Ann Mills');

        $this->client->request('GET', '/admin/logs?group=auth');
        self::assertResponseIsSuccessful();

        $this->client->request('GET', '/admin/world');
        self::assertResponseIsSuccessful();
        self::assertSelectorExists('#world-map');
        self::assertResponseHeaderSame('Content-Security-Policy', "default-src 'self'; img-src 'self' data:; style-src 'self'; script-src 'self'; frame-ancestors 'none'; form-action 'self'; base-uri 'none'");
    }

    public function testWorldViewShowsLivePlayers(): void
    {
        $player = $this->user('Rachel Wall');
        $this->client->loginUser($player);
        $this->postJson('/api/v1/presence/sync', ['sceneId' => 'sea:mediterranean', 'x' => 640.5, 'z' => -880.25, 'headingDeg' => 95, 'speedKn' => 7.25]);
        self::assertResponseIsSuccessful();

        $this->client->loginUser($this->user('Harbour Master', admin: true));
        $this->client->request('GET', '/admin/world/map.json');
        self::assertResponseIsSuccessful();
        $map = $this->json();
        self::assertSame('mediterranean', $map['region']['id']);
        self::assertNotEmpty($map['coastlines']);
        self::assertCount(1005, $map['region']['settlements']);
        self::assertContains('gn-3164603', array_column($map['region']['settlements'], 'id'));

        $this->client->request('GET', '/admin/world/players.json');
        self::assertResponseIsSuccessful();
        $players = $this->json()['players'];
        self::assertCount(1, $players);
        self::assertSame('Rachel Wall', $players[0]['name']);
        self::assertSame(640.5, $players[0]['x']);
        self::assertSame(-880.25, $players[0]['z']);
        self::assertSame(7.3, $players[0]['speedKn']);
        self::assertArrayNotHasKey('email', $players[0], 'The world feed carries no account details.');
    }

    public function testSuspendEndsSessionsAndBlocksSignIn(): void
    {
        $player = $this->user('Edward Low');
        $this->client->loginUser($player);
        $this->client->request('GET', '/api/v1/me');
        $playerCookies = $this->client->getCookieJar()->all();

        $this->adminAction($player, 'suspend', ['reason' => 'Spam in chat']);
        self::assertContains(AuditType::ADMIN_SUSPEND, $this->auditTypes());

        $this->restoreCookies($playerCookies);
        $this->client->request('GET', '/api/v1/me');
        self::assertResponseStatusCodeSame(401);

        $this->client->getCookieJar()->clear();
        $this->postJson('/api/v1/auth/login', ['email' => 'edward.low@example.test', 'password' => 'correct horse battery']);
        self::assertResponseStatusCodeSame(403);
        self::assertSame('account_suspended', $this->errorCode());

        $this->adminAction($player, 'unsuspend');
        $this->client->getCookieJar()->clear();
        $this->postJson('/api/v1/auth/login', ['email' => 'edward.low@example.test', 'password' => 'correct horse battery']);
        self::assertResponseIsSuccessful();
    }

    public function testForceLogoutInvalidatesAnOpenSession(): void
    {
        $player = $this->user('Calico Jack');
        $this->client->loginUser($player);
        $this->client->request('GET', '/api/v1/me');
        self::assertResponseIsSuccessful();
        $playerCookies = $this->client->getCookieJar()->all();

        $this->adminAction($player, 'force-logout');

        $this->restoreCookies($playerCookies);
        $this->client->request('GET', '/api/v1/me');
        self::assertResponseStatusCodeSame(401);
    }

    public function testAdminCannotLockThemselvesOut(): void
    {
        $admin = $this->user('Harbour Master', admin: true);
        $this->client->loginUser($admin);
        foreach (['suspend', 'revoke-admin', 'delete'] as $action) {
            $this->client->request('GET', '/admin/users/'.$admin->getId());
            $token = $this->csrf();
            $this->client->request('POST', '/admin/users/'.$admin->getId().'/'.$action, ['_token' => $token, 'reason' => 'x', 'confirm_email' => $admin->getEmail()]);
            self::assertResponseRedirects('/admin/users/'.$admin->getId());
            $this->client->followRedirect();
            self::assertSelectorTextContains('.notice.error', 'your own account');
        }
        self::assertTrue($this->reload($admin)->isAdmin());
    }

    public function testActionsNeedAValidFormToken(): void
    {
        $player = $this->user('Black Bart');
        $this->client->loginUser($this->user('Harbour Master', admin: true));
        $this->client->request('POST', '/admin/users/'.$player->getId().'/grant-admin', ['_token' => 'forged']);
        self::assertResponseStatusCodeSame(403);
        self::assertFalse($this->reload($player)->isAdmin());
    }

    public function testDeleteNeedsTheEmailAndKeepsTheLogLabel(): void
    {
        $player = $this->user('Stede Bonnet');
        $id = $player->getId();
        $this->adminAction($player, 'delete', ['confirm_email' => 'wrong@example.test'], expectError: true);
        $this->adminAction($player, 'delete', ['confirm_email' => 'Stede.Bonnet@example.test'], redirect: '/admin/users');
        /** @var EntityManagerInterface $em */
        $em = static::getContainer()->get(EntityManagerInterface::class);
        $em->clear();
        self::assertNull($em->find(User::class, $id));
        $this->client->request('GET', '/admin/logs?group=admin');
        self::assertSelectorTextContains('table', 'Stede Bonnet');
    }

    /** @param array<string, string> $fields */
    private function adminAction(User $user, string $action, array $fields = [], bool $expectError = false, ?string $redirect = null): void
    {
        $this->client->getCookieJar()->clear();
        $admin = $this->findUser('harbour.master@example.test') ?? $this->user('Harbour Master', admin: true);
        $this->client->loginUser($admin);
        $this->client->request('GET', '/admin/users/'.$user->getId());
        $token = $this->csrf();
        $this->client->request('POST', '/admin/users/'.$user->getId().'/'.$action, ['_token' => $token, ...$fields]);
        self::assertResponseRedirects($redirect ?? '/admin/users/'.$user->getId());
        $this->client->followRedirect();
        self::assertSelectorExists($expectError ? '.notice.error' : '.notice.success');
    }

    /** @param array<\Symfony\Component\BrowserKit\Cookie> $cookies */
    private function restoreCookies(array $cookies): void
    {
        $this->client->getCookieJar()->clear();
        foreach ($cookies as $cookie) {
            $this->client->getCookieJar()->set($cookie);
        }
    }

    private function csrf(): string
    {
        $token = $this->client->getCrawler()->filter('input[name=_token]')->first()->attr('value');
        self::assertIsString($token);

        return $token;
    }

    private function reload(User $user): User
    {
        /** @var EntityManagerInterface $em */
        $em = static::getContainer()->get(EntityManagerInterface::class);
        $em->clear();
        $fresh = $em->find(User::class, $user->getId());
        self::assertInstanceOf(User::class, $fresh);

        return $fresh;
    }

    private function findUser(string $email): ?User
    {
        /** @var EntityManagerInterface $em */
        $em = static::getContainer()->get(EntityManagerInterface::class);

        return $em->getRepository(User::class)->findOneBy(['email' => $email]);
    }
}
