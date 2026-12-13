<?php

declare(strict_types=1);

namespace App\Tests\Unit;

use App\Entity\User;
use PHPUnit\Framework\TestCase;

final class UserTest extends TestCase
{
    public function testSessionCopyIsEqualUntilSessionsAreEnded(): void
    {
        $user = self::confirmedUser();
        $user->setPassword('$2y$hash');
        $session = unserialize(serialize($user));
        self::assertInstanceOf(User::class, $session);
        self::assertNotSame('$2y$hash', $session->getPassword(), 'The session never stores the password hash.');
        self::assertTrue($user->isEqualTo($session));

        $user->endAllSessions();
        self::assertFalse($user->isEqualTo($session));
    }

    public function testPasswordChangeEndsSessions(): void
    {
        $user = self::confirmedUser();
        $user->setPassword('old');
        $session = unserialize(serialize($user));
        self::assertInstanceOf(User::class, $session);
        $user->setPassword('new');
        self::assertFalse($user->isEqualTo($session));
    }

    public function testRoles(): void
    {
        $user = new User('ada@example.test', 'Ada', new \DateTimeImmutable('2026-12-13'));
        self::assertSame(['ROLE_USER'], $user->getRoles());
        $user->setAdmin(true);
        $user->setAdmin(true);
        self::assertSame(['ROLE_ADMIN', 'ROLE_USER'], $user->getRoles());
        $user->setAdmin(false);
        self::assertFalse($user->isAdmin());
    }

    public function testSuspensionEndsSessions(): void
    {
        $user = new User('ada@example.test', 'Ada', new \DateTimeImmutable('2026-12-13'));
        $version = $user->getSessionVersion();
        $user->suspend(new \DateTimeImmutable('2026-12-13'), 'spam');
        self::assertTrue($user->isSuspended());
        self::assertSame($version + 1, $user->getSessionVersion());
    }

    public function testSuspensionWrittenWithoutNewSessionVersionStillEndsSessions(): void
    {
        $user = self::confirmedUser();
        $session = unserialize(serialize($user));
        self::assertInstanceOf(User::class, $session);
        self::assertTrue($session->isEqualTo($user));

        // A suspension set straight in the database, without the session version bump.
        (new \ReflectionProperty(User::class, 'suspendedAt'))->setValue($user, new \DateTimeImmutable('2026-12-13'));
        self::assertFalse($session->isEqualTo($user));
    }

    public function testUnconfirmedAccountHasNoValidSession(): void
    {
        $user = new User('ada@example.test', 'Ada', new \DateTimeImmutable('2026-12-13'));
        $session = unserialize(serialize($user));
        self::assertInstanceOf(User::class, $session);
        self::assertFalse($session->isEqualTo($user));
    }

    private static function confirmedUser(): User
    {
        $user = new User('ada@example.test', 'Ada', new \DateTimeImmutable('2026-12-13'));
        $user->markEmailVerified(new \DateTimeImmutable('2026-12-13'));

        return $user;
    }
}
