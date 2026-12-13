<?php

declare(strict_types=1);

namespace App\Security;

use App\Entity\User;
use Symfony\Component\Security\Core\Authentication\Token\TokenInterface;
use Symfony\Component\Security\Core\Exception\CustomUserMessageAccountStatusException;
use Symfony\Component\Security\Core\User\UserCheckerInterface;
use Symfony\Component\Security\Core\User\UserInterface;

/** Runs at login and, with user_checker_on_refresh, on every request of an open session. */
final class UserChecker implements UserCheckerInterface
{
    public const SUSPENDED = 'This account is suspended.';
    public const UNVERIFIED = 'Confirm your email address before you sign in. Check your inbox for the link.';

    public function checkPreAuth(UserInterface $user, ?TokenInterface $token = null): void
    {
        if (!$user instanceof User) {
            return;
        }
        if ($user->isSuspended()) {
            throw new CustomUserMessageAccountStatusException(self::SUSPENDED);
        }
    }

    public function checkPostAuth(UserInterface $user, ?TokenInterface $token = null): void
    {
        if ($user instanceof User && !$user->isEmailVerified()) {
            throw new CustomUserMessageAccountStatusException(self::UNVERIFIED);
        }
    }
}
