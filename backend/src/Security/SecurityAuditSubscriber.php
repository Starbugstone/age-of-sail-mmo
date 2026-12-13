<?php

declare(strict_types=1);

namespace App\Security;

use App\Account\EmailAddress;
use App\Audit\AuditLog;
use App\Audit\AuditType;
use App\Entity\User;
use App\Presence\PresenceStore;
use App\Repository\UserRepository;
use Doctrine\ORM\EntityManagerInterface;
use Psr\Clock\ClockInterface;
use Symfony\Component\EventDispatcher\Attribute\AsEventListener;
use Symfony\Component\Security\Core\Exception\TooManyLoginAttemptsAuthenticationException;
use Symfony\Component\Security\Http\Authenticator\Passport\Badge\UserBadge;
use Symfony\Component\Security\Http\Event\LoginFailureEvent;
use Symfony\Component\Security\Http\Event\LoginSuccessEvent;
use Symfony\Component\Security\Http\Event\LogoutEvent;

/**
 * Audits sign-ins and sign-outs. A failed attempt on an unknown address is logged without the
 * address, so the log does not collect emails of people without an account.
 */
final class SecurityAuditSubscriber
{
    public function __construct(
        private readonly AuditLog $audit,
        private readonly UserRepository $users,
        private readonly EntityManagerInterface $em,
        private readonly PresenceStore $presence,
        private readonly ClockInterface $clock,
    ) {
    }

    #[AsEventListener]
    public function onLoginSuccess(LoginSuccessEvent $event): void
    {
        $user = $event->getUser();
        if (!$user instanceof User) {
            return;
        }
        $user->recordLogin($this->clock->now());
        $this->audit->record(AuditType::LOGIN_SUCCESS, $user, $user, ['via' => $event->getFirewallName().':'.self::authenticatorName($event->getAuthenticator())]);
        $this->em->flush();
    }

    #[AsEventListener]
    public function onLoginFailure(LoginFailureEvent $event): void
    {
        $exception = $event->getException();
        // Read the identifier from the badge: Passport::getUser() would load (and throw for) an unknown account.
        $identifier = $event->getPassport()?->getBadge(UserBadge::class)?->getUserIdentifier();
        if (!\is_string($identifier) || '' === $identifier) {
            $identifier = self::identifierFromRequest($event->getRequest()->getPayload()->all());
        }
        $subject = null === $identifier ? null : $this->users->findOneByEmail(EmailAddress::normalize($identifier));
        $type = $exception instanceof TooManyLoginAttemptsAuthenticationException ? AuditType::LOGIN_THROTTLED : AuditType::LOGIN_FAILURE;
        $this->audit->recordNow($type, null, $subject, ['reason' => $exception->getMessageKey()]);
    }

    #[AsEventListener]
    public function onLogout(LogoutEvent $event): void
    {
        $user = $event->getToken()?->getUser();
        if (!$user instanceof User || null === $user->getId()) {
            return;
        }
        $managed = $this->users->find($user->getId());
        $this->presence->remove($user);
        $this->audit->recordNow(AuditType::LOGOUT, $managed, $managed);
    }

    /** @param array<array-key, mixed> $payload */
    private static function identifierFromRequest(array $payload): ?string
    {
        $email = $payload['email'] ?? null;

        return \is_string($email) && '' !== $email ? $email : null;
    }

    private static function authenticatorName(object $authenticator): string
    {
        $class = $authenticator::class;

        return match (true) {
            str_contains($class, 'Json') => 'json',
            str_contains($class, 'Form') => 'form',
            default => 'other',
        };
    }
}
