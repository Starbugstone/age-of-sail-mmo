<?php

declare(strict_types=1);

namespace App\Tests\Functional;

use App\Tests\Factory;

final class PasswordResetTest extends WebCase
{
    public function testResetChangesPasswordAndEndsOtherSessions(): void
    {
        $user = $this->user('Jean Bart');
        $this->client->loginUser($user);
        $this->client->request('GET', '/api/v1/me');
        self::assertResponseIsSuccessful();

        $this->postJson('/api/v1/auth/password-reset', ['email' => 'JEAN.BART@example.test']);
        self::assertResponseStatusCodeSame(202);
        $link = $this->linkFromLastEmail();
        parse_str((string) parse_url($link, \PHP_URL_QUERY), $query);
        self::assertIsString($query['token']);

        $this->postJson('/api/v1/auth/password-reset/confirm', ['token' => $query['token'], 'password' => 'a brand new passphrase']);
        self::assertResponseIsSuccessful();

        // The session opened before the reset no longer authenticates.
        $this->client->request('GET', '/api/v1/me');
        self::assertResponseStatusCodeSame(401);

        $this->postJson('/api/v1/auth/login', ['email' => 'jean.bart@example.test', 'password' => Factory::PASSWORD]);
        self::assertResponseStatusCodeSame(401);
        $this->postJson('/api/v1/auth/login', ['email' => 'jean.bart@example.test', 'password' => 'a brand new passphrase']);
        self::assertResponseIsSuccessful();

        $this->postJson('/api/v1/auth/password-reset/confirm', ['token' => $query['token'], 'password' => 'another passphrase']);
        self::assertResponseStatusCodeSame(409);
        self::assertSame('invalid_token', $this->errorCode());
    }

    public function testUnknownAddressGetsTheSameAnswerAndNoEmail(): void
    {
        $this->postJson('/api/v1/auth/password-reset', ['email' => 'nobody@example.test']);
        self::assertResponseStatusCodeSame(202);
        self::assertEmailCount(0);
    }

    public function testBrowserResetPage(): void
    {
        $this->user('Grace O Malley');
        $crawler = $this->client->request('GET', '/forgot-password');
        $this->client->submit($crawler->selectButton('Send reset link')->form(), ['email' => 'grace.o.malley@example.test']);
        self::assertResponseIsSuccessful();
        $link = $this->linkFromLastEmail();

        $crawler = $this->client->request('GET', $link);
        self::assertResponseIsSuccessful();
        $this->client->submit($crawler->selectButton('Save password')->form(), ['password' => 'a brand new passphrase']);
        self::assertSelectorTextContains('h1', 'Password changed');

        $this->client->request('GET', '/reset-password?token=forged');
        self::assertResponseStatusCodeSame(410);
    }
}
