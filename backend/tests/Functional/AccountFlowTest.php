<?php

declare(strict_types=1);

namespace App\Tests\Functional;

use App\Audit\AuditType;

final class AccountFlowTest extends WebCase
{
    public function testRegisterConfirmSignInAndOut(): void
    {
        $this->postJson('/api/v1/auth/register', ['email' => ' Ada@Example.TEST ', 'displayName' => 'Captain  Ada', 'password' => 'correct horse battery']);
        self::assertResponseStatusCodeSame(202);
        self::assertEmailCount(1);
        $link = $this->linkFromLastEmail();
        self::assertStringContainsString('/verify-email?token=', $link);

        $this->postJson('/api/v1/auth/login', ['email' => 'ada@example.test', 'password' => 'correct horse battery']);
        self::assertResponseStatusCodeSame(403);
        self::assertSame('email_not_verified', $this->errorCode());

        // GET only shows a button: a mail scanner opening the link does not use the token.
        $crawler = $this->client->request('GET', $link);
        self::assertResponseIsSuccessful();
        $this->client->submit($crawler->selectButton('Confirm email address')->form());
        self::assertResponseIsSuccessful();
        self::assertSelectorTextContains('h1', 'Email confirmed');

        $this->postJson('/api/v1/auth/login', ['email' => 'ADA@example.test', 'password' => 'correct horse battery']);
        self::assertResponseIsSuccessful();
        $user = $this->json()['user'];
        self::assertIsArray($user);
        self::assertSame('ada@example.test', $user['email']);
        self::assertSame('Captain Ada', $user['displayName'], 'Whitespace in the captain name is collapsed.');

        $this->client->request('GET', '/api/v1/me');
        self::assertResponseIsSuccessful();

        $this->postJson('/api/v1/auth/logout', []);
        self::assertResponseStatusCodeSame(204);
        $this->client->request('GET', '/api/v1/me');
        self::assertResponseStatusCodeSame(401);
        self::assertSame('unauthenticated', $this->errorCode());

        self::assertSame([
            AuditType::REGISTERED,
            AuditType::VERIFICATION_SENT,
            AuditType::LOGIN_FAILURE,
            AuditType::EMAIL_VERIFIED,
            AuditType::LOGIN_SUCCESS,
            AuditType::LOGOUT,
        ], $this->auditTypes());
    }

    public function testVerificationLinkWorksOnce(): void
    {
        $this->postJson('/api/v1/auth/register', ['email' => 'bo@example.test', 'displayName' => 'Bo', 'password' => 'correct horse battery']);
        self::assertResponseStatusCodeSame(422, 'Captain names need three characters.');
        $this->postJson('/api/v1/auth/register', ['email' => 'bo@example.test', 'displayName' => 'Bosun', 'password' => 'correct horse battery']);
        $link = $this->linkFromLastEmail();
        $crawler = $this->client->request('GET', $link);
        $form = $crawler->selectButton('Confirm email address')->form();
        $this->client->submit($form);
        self::assertResponseIsSuccessful();
        $this->client->submit($form);
        self::assertResponseStatusCodeSame(410);
    }

    public function testExistingEmailIsNotRevealed(): void
    {
        $this->user('Grace Hopper');
        $this->postJson('/api/v1/auth/register', ['email' => 'grace.hopper@example.test', 'displayName' => 'Someone Else', 'password' => 'correct horse battery']);
        self::assertResponseStatusCodeSame(202);
        self::assertEmailCount(1);
        $message = self::getMailerMessage();
        self::assertNotNull($message);
        self::assertEmailSubjectContains($message, 'already have an account');

        $this->postJson('/api/v1/auth/register', ['email' => 'new@example.test', 'displayName' => 'grace hopper', 'password' => 'correct horse battery']);
        self::assertResponseStatusCodeSame(409);
        self::assertSame('display_name_taken', $this->errorCode());
    }

    public function testWrongPasswordAndUnknownEmailAnswerAlike(): void
    {
        $this->user('Anne Bonny');
        $this->postJson('/api/v1/auth/login', ['email' => 'anne.bonny@example.test', 'password' => 'wrong password!']);
        self::assertResponseStatusCodeSame(401);
        $wrong = $this->client->getResponse()->getContent();
        $this->postJson('/api/v1/auth/login', ['email' => 'nobody@example.test', 'password' => 'wrong password!']);
        self::assertResponseStatusCodeSame(401);
        self::assertSame($wrong, $this->client->getResponse()->getContent());
        self::assertSame([AuditType::LOGIN_FAILURE, AuditType::LOGIN_FAILURE], $this->auditTypes());
    }

    public function testBrowserSignInPage(): void
    {
        $this->user('Mary Read');
        $crawler = $this->client->request('GET', '/login');
        self::assertResponseIsSuccessful();
        $this->client->submit($crawler->selectButton('Sign in')->form(), ['email' => 'mary.read@example.test', 'password' => 'correct horse battery']);
        self::assertResponseRedirects('/account');
        $this->client->followRedirect();
        self::assertSelectorTextContains('h1', 'Captain Mary Read');
    }

    public function testBrowserRegistrationShowsFieldErrors(): void
    {
        $crawler = $this->client->request('GET', '/register');
        $this->client->submit($crawler->selectButton('Create account')->form(), ['email' => 'not-an-email', 'displayName' => 'Ok Name', 'password' => 'short']);
        self::assertResponseStatusCodeSame(422);
        self::assertSelectorExists('input[name=email][aria-invalid=true]');
        self::assertSelectorExists('#password-error');
        self::assertEmailCount(0);
    }
}
