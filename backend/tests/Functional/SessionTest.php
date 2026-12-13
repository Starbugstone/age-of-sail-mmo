<?php

declare(strict_types=1);

namespace App\Tests\Functional;

use App\Tests\Factory;
use Symfony\Component\BrowserKit\Cookie;

final class SessionTest extends WebCase
{
    /** The test environment's mock session storage; the real cookie is AOSSESSID (checked in the curl journey). */
    private const COOKIE = 'MOCKSESSID';

    public function testAnonymousSessionAnswers200(): void
    {
        $this->client->request('GET', '/api/v1/auth/session');
        self::assertResponseIsSuccessful();
        self::assertSame(['authenticated' => false, 'guestPlay' => true], $this->json());
        self::assertStringContainsString('no-store', (string) $this->client->getResponse()->headers->get('Cache-Control'));
    }

    public function testSignedInSessionCarriesTheAccount(): void
    {
        $user = $this->user('Ching Shih');
        $this->client->loginUser($user);
        $this->client->request('GET', '/api/v1/auth/session');
        self::assertResponseIsSuccessful();
        $body = $this->json();
        self::assertTrue($body['authenticated']);
        self::assertSame($user->getId(), $body['user']['id']);
        self::assertSame('Ching Shih', $body['user']['displayName']);
        $this->client->request('GET', '/api/v1/me');
        self::assertSame($this->json()['user'], $body['user'], 'Same shape as /api/v1/me.');
    }

    public function testSuspendedOrEndedSessionsReadAsSignedOut(): void
    {
        $user = $this->user('Edward Low');
        $this->client->loginUser($user);
        $this->client->request('GET', '/api/v1/auth/session');
        self::assertTrue($this->json()['authenticated']);
        $this->db()->executeStatement('UPDATE user_account SET suspended_at = UTC_TIMESTAMP() WHERE id = ?', [$user->getId()]);
        $this->client->request('GET', '/api/v1/auth/session');
        self::assertResponseIsSuccessful();
        self::assertSame(['authenticated' => false, 'guestPlay' => true], $this->json());

        $other = $this->user('Calico Jack');
        $this->client->loginUser($other);
        $this->client->request('GET', '/api/v1/auth/session');
        $signedIn = $this->json();
        self::assertTrue($signedIn['authenticated']);
        $this->db()->executeStatement('UPDATE user_account SET session_version = session_version + 1 WHERE id = ?', [$other->getId()]);
        $this->client->request('GET', '/api/v1/auth/session');
        self::assertSame(['authenticated' => false, 'guestPlay' => true], $this->json());
    }

    public function testSignInRotatesTheSessionIdAndSignOutKillsTheOldCookie(): void
    {
        $this->user('Anne Bonny');
        // A session id planted before sign-in (fixation attempt).
        $before = 'f1xedf1xedf1xedf1xedf1xedf1xed00';
        $this->client->getCookieJar()->set(new Cookie(self::COOKIE, $before));

        $this->postJson('/api/v1/auth/login', ['email' => 'anne.bonny@example.test', 'password' => Factory::PASSWORD]);
        self::assertResponseIsSuccessful();
        $signedIn = $this->client->getCookieJar()->get(self::COOKIE)?->getValue();
        self::assertNotNull($signedIn);
        self::assertNotSame($before, $signedIn, 'Sign-in issues a new session id (no fixation).');
        $this->client->request('GET', '/api/v1/captain');
        self::assertResponseIsSuccessful();

        $this->postJson('/api/v1/auth/logout', []);
        self::assertResponseStatusCodeSame(204);
        $this->client->getCookieJar()->clear();
        $this->client->getCookieJar()->set(new Cookie(self::COOKIE, $signedIn));
        $this->client->request('GET', '/api/v1/captain');
        self::assertResponseStatusCodeSame(401, 'The signed-out cookie is dead.');
        $this->client->request('GET', '/api/v1/auth/session');
        self::assertSame(['authenticated' => false, 'guestPlay' => true], $this->json());
    }
}
