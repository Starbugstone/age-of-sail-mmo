<?php

declare(strict_types=1);

namespace App\Account;

use App\Audit\AuditLog;
use App\Audit\AuditType;
use App\Entity\User;
use App\Presence\PresenceStore;
use App\Repository\UserRepository;
use App\Settings\GameSettings;
use Doctrine\ORM\EntityManagerInterface;
use Psr\Clock\ClockInterface;

/**
 * Account changes made by an administrator. Each change and its audit row commit together.
 * An administrator cannot suspend, demote or delete their own account, and the last
 * administrator cannot be removed, so the panel cannot lock everyone out.
 */
final class AdminActions
{
    public function __construct(
        private readonly EntityManagerInterface $em,
        private readonly UserRepository $users,
        private readonly AuditLog $audit,
        private readonly PresenceStore $presence,
        private readonly AccountService $accounts,
        private readonly ClockInterface $clock,
    ) {
    }

    public function suspend(User $admin, User $user, string $reason): void
    {
        $this->refuseSelf($admin, $user, 'suspend');
        $reason = mb_substr(trim($reason), 0, 255);
        if ('' === $reason) {
            throw new AccountException('reason_required', 'Give a reason for the suspension.');
        }
        $user->suspend($this->clock->now(), $reason);
        $this->audit->record(AuditType::ADMIN_SUSPEND, $admin, $user, ['reason' => $reason]);
        $this->em->flush();
        $this->presence->remove($user);
    }

    public function unsuspend(User $admin, User $user): void
    {
        $user->unsuspend();
        $this->audit->record(AuditType::ADMIN_UNSUSPEND, $admin, $user);
        $this->em->flush();
    }

    public function setAdmin(User $admin, User $user, bool $grant): void
    {
        if (!$grant) {
            $this->refuseSelf($admin, $user, 'remove the administrator role from');
        }
        if ($user->isAdmin() === $grant) {
            return;
        }
        $user->setAdmin($grant);
        $user->endAllSessions();
        $this->audit->record($grant ? AuditType::ADMIN_GRANT : AuditType::ADMIN_REVOKE, $admin, $user);
        $this->em->flush();
    }

    /**
     * Gives the account its own captain limit, or null to follow the global setting
     * (docs/captains.md#limits). Captains above a lowered limit are kept.
     */
    public function setCaptainLimit(User $admin, User $user, ?int $limit): void
    {
        if (null !== $limit && ($limit < 1 || $limit > GameSettings::CAPTAIN_LIMIT_MAX)) {
            throw new AccountException('invalid_captain_limit', \sprintf('The captain limit is between 1 and %d, or empty for the global setting.', GameSettings::CAPTAIN_LIMIT_MAX));
        }
        $old = $user->getCaptainLimit();
        if ($old === $limit) {
            return;
        }
        $user->setCaptainLimit($limit);
        $this->audit->record(AuditType::ADMIN_CAPTAIN_LIMIT, $admin, $user, ['old' => $old ?? 'default', 'new' => $limit ?? 'default']);
        $this->em->flush();
    }

    public function forceLogout(User $admin, User $user): void
    {
        $user->endAllSessions();
        $this->audit->record(AuditType::ADMIN_FORCE_LOGOUT, $admin, $user);
        $this->em->flush();
        $this->presence->remove($user);
    }

    public function markEmailVerified(User $admin, User $user): void
    {
        if ($user->isEmailVerified()) {
            return;
        }
        $user->markEmailVerified($this->clock->now());
        $this->audit->record(AuditType::ADMIN_VERIFY_EMAIL, $admin, $user);
        $this->em->flush();
    }

    public function sendPasswordReset(User $admin, User $user): void
    {
        $this->accounts->requestPasswordReset($user->getEmail(), $admin);
    }

    /** The confirmation must repeat the account's email address. */
    public function delete(User $admin, User $user, string $confirmEmail): void
    {
        $this->refuseSelf($admin, $user, 'delete');
        if (EmailAddress::normalize($confirmEmail) !== $user->getEmail()) {
            throw new AccountException('confirmation_mismatch', 'Type the account email address to confirm the deletion.');
        }
        if ($user->isAdmin() && $this->users->countAdmins() <= 1) {
            throw new AccountException('last_admin', 'The last administrator cannot be deleted.');
        }
        $this->audit->record(AuditType::ADMIN_DELETE, $admin, null, ['captain' => $user->getDisplayName(), 'userId' => $user->getId()]);
        $this->em->remove($user);
        $this->em->flush();
    }

    private function refuseSelf(User $admin, User $user, string $verb): void
    {
        if ($admin->getId() === $user->getId()) {
            throw new AccountException('self_action', \sprintf('You cannot %s your own account.', $verb));
        }
    }
}
