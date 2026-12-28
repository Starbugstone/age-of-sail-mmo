<?php

declare(strict_types=1);

namespace App\Audit;

use App\Entity\AuditEvent;
use App\Entity\User;
use Doctrine\ORM\EntityManagerInterface;

/**
 * The part of the audit log a player may read about their own account: a time and a fixed
 * sentence per event. It never returns IP addresses, context values or the name of whoever
 * acted, and it reads only rows whose subject is the account, so actions an administrator
 * takes on other accounts stay in the admin log.
 */
final class AccountActivity
{
    private const LABELS = [
        AuditType::LOGIN_SUCCESS => 'Signed in',
        AuditType::LOGIN_FAILURE => 'Failed sign-in attempt',
        AuditType::LOGIN_THROTTLED => 'Sign-in blocked after too many attempts',
        AuditType::LOGOUT => 'Signed out',
        AuditType::REGISTERED => 'Account created',
        AuditType::CLI_CREATE_USER => 'Account created by an administrator',
        AuditType::REGISTER_EXISTING_EMAIL => 'Someone tried to sign up with your email address',
        AuditType::VERIFICATION_SENT => 'Confirmation email sent',
        AuditType::EMAIL_VERIFIED => 'Email address confirmed',
        AuditType::PASSWORD_RESET_REQUESTED => 'Password reset email requested',
        AuditType::PASSWORD_RESET => 'Password reset with an email link',
        AuditType::PASSWORD_CHANGED => 'Password changed',
        AuditType::PASSWORD_CHANGE_FAILED => 'Password change refused: wrong current password',
        AuditType::SESSIONS_ENDED => 'Signed out on all devices',
        AuditType::CAPTAIN_COMMISSIONED => 'New captain commissioned',
        AuditType::CAPTAIN_SWITCHED => 'Changed default captain',
        AuditType::MARKET_NAME => 'Changed how market moves name you',
        AuditType::ADMIN_CAPTAIN_LIMIT => 'Captain limit changed by an administrator',
        AuditType::ADMIN_CAPTAIN_STORES => 'A captain\'s silver or cargo changed by an administrator',
        AuditType::ADMIN_SUSPEND => 'Account suspended by an administrator',
        AuditType::ADMIN_UNSUSPEND => 'Suspension lifted by an administrator',
        AuditType::ADMIN_FORCE_LOGOUT => 'All sessions ended by an administrator',
        AuditType::ADMIN_VERIFY_EMAIL => 'Email address confirmed by an administrator',
        AuditType::ADMIN_SEND_RESET => 'Password reset email sent by an administrator',
        AuditType::ADMIN_RESET_PROGRESS => 'Game progress reset by an administrator',
        AuditType::ADMIN_GRANT => 'Administrator role granted',
        AuditType::ADMIN_REVOKE => 'Administrator role removed',
    ];

    private const SIGN_IN_PLACES = ['main:form' => 'on the website', 'main:json' => 'from the game'];

    public function __construct(private readonly EntityManagerInterface $em)
    {
    }

    /**
     * Newest first. Served by idx_audit_subject (subject_id, id).
     *
     * @return list<array{at: \DateTimeImmutable, label: string}>
     */
    public function recent(User $user, int $limit = 10): array
    {
        /** @var list<AuditEvent> $events */
        $events = $this->em->createQuery('SELECT e FROM '.AuditEvent::class.' e WHERE e.subject = :user AND e.type IN (:types) ORDER BY e.id DESC')
            ->setParameter('user', $user)
            ->setParameter('types', array_keys(self::LABELS))
            ->setMaxResults($limit)
            ->getResult();

        return array_map(static fn (AuditEvent $e): array => ['at' => $e->getOccurredAt(), 'label' => self::label($e)], $events);
    }

    private static function label(AuditEvent $event): string
    {
        $label = self::LABELS[$event->getType()];
        if (AuditType::LOGIN_SUCCESS === $event->getType()) {
            $place = self::SIGN_IN_PLACES[(string) ($event->getContext()['via'] ?? '')] ?? null;

            return null === $place ? $label : $label.' '.$place;
        }

        return $label;
    }
}
