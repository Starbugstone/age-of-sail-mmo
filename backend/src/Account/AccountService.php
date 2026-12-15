<?php

declare(strict_types=1);

namespace App\Account;

use App\Audit\AuditLog;
use App\Audit\AuditType;
use App\Entity\EmailToken;
use App\Entity\User;
use App\Repository\UserRepository;
use Doctrine\DBAL\Exception\UniqueConstraintViolationException;
use Doctrine\ORM\EntityManagerInterface;
use Psr\Clock\ClockInterface;
use Symfony\Component\PasswordHasher\Hasher\UserPasswordHasherInterface;

/**
 * Sign-up, email verification, password reset and the changes a player makes to their own
 * account. Transport-free: the web pages, the JSON API
 * and the console commands call the same methods.
 *
 * Sign-up and reset requests answer the same way whether or not the address has an account,
 * so neither reveals who is registered. The owner of an existing address gets an email instead.
 */
final class AccountService
{
    public function __construct(
        private readonly EntityManagerInterface $em,
        private readonly UserRepository $users,
        private readonly UserPasswordHasherInterface $hasher,
        private readonly EmailTokens $tokens,
        private readonly AccountMailer $mailer,
        private readonly AuditLog $audit,
        private readonly ClockInterface $clock,
    ) {
    }

    /**
     * @throws AccountException when the captain name is taken
     */
    public function register(RegistrationInput $input): void
    {
        $email = EmailAddress::normalize($input->email);
        $displayName = self::normalizeDisplayName($input->displayName);

        $existing = $this->users->findOneByEmail($email);
        if (null !== $existing) {
            $this->mailer->sendAlreadyRegistered($existing, $this->tokens->issue($existing, EmailToken::PURPOSE_RESET));
            $this->audit->recordNow(AuditType::REGISTER_EXISTING_EMAIL, null, $existing);

            return;
        }
        if ($this->users->displayNameExists($displayName)) {
            throw AccountException::displayNameTaken();
        }

        $user = new User($email, $displayName, $this->clock->now());
        $user->setPassword($this->hasher->hashPassword($user, $input->password));
        $this->em->persist($user);
        $this->audit->record(AuditType::REGISTERED, $user, $user);
        try {
            $this->em->flush();
        } catch (UniqueConstraintViolationException) {
            // A concurrent sign-up took the address or the name between the checks and the insert.
            throw AccountException::displayNameTaken();
        }

        $this->sendVerification($user);
    }

    public function saveSound(User $user, SoundInput $input): void
    {
        // A tab can outlive the account that signed in with this browser's session cookie.
        if ($input->expectedUserId !== $user->getId()) {
            throw new AccountException('account_changed', 'The signed-in account has changed.');
        }

        $changed = $this->em->getConnection()->executeStatement(
            'UPDATE user_account
             SET sound_muted = ?, sound_volume = ?, sound_ambient = ?, sound_effects = ?, sound_revision = sound_revision + 1
             WHERE id = ? AND session_version = ? AND sound_revision = ?',
            [(int) $input->muted, $input->volume, $input->ambient, $input->effects, $user->getId(), $user->getSessionVersion(), $input->revision],
        );
        if (0 === $changed) {
            throw new AccountException('sound_changed', 'Refresh your sound settings before saving again.');
        }
    }

    public function sendVerification(User $user): void
    {
        if ($user->isEmailVerified()) {
            return;
        }
        $this->mailer->sendVerification($user, $this->tokens->issue($user, EmailToken::PURPOSE_VERIFY));
        $this->audit->recordNow(AuditType::VERIFICATION_SENT, null, $user);
    }

    /** Sends a new verification link if the address belongs to an unverified account. */
    public function resendVerification(string $email): void
    {
        $user = $this->users->findOneByEmail(EmailAddress::normalize($email));
        if (null !== $user && !$user->isSuspended()) {
            $this->sendVerification($user);
        }
    }

    /**
     * @throws AccountException for an invalid or expired link
     */
    public function verifyEmail(string $token): User
    {
        $user = $this->tokens->redeem($token, EmailToken::PURPOSE_VERIFY) ?? throw AccountException::invalidToken();
        $user->markEmailVerified($this->clock->now());
        $this->audit->record(AuditType::EMAIL_VERIFIED, $user, $user);
        $this->em->flush();

        return $user;
    }

    public function requestPasswordReset(string $email, ?User $requestedBy = null): void
    {
        $user = $this->users->findOneByEmail(EmailAddress::normalize($email));
        if (null === $user || $user->isSuspended()) {
            return;
        }
        $this->mailer->sendPasswordReset($user, $this->tokens->issue($user, EmailToken::PURPOSE_RESET));
        $this->audit->recordNow(
            null === $requestedBy ? AuditType::PASSWORD_RESET_REQUESTED : AuditType::ADMIN_SEND_RESET,
            $requestedBy,
            $user,
        );
    }

    public function isResetTokenValid(string $token): bool
    {
        return $this->tokens->isValid($token, EmailToken::PURPOSE_RESET);
    }

    /**
     * Sets the new password and ends every open session. Following the link also proves the
     * address, so an unverified account becomes verified.
     *
     * @throws AccountException for an invalid or expired link
     */
    public function resetPassword(PasswordInput $input): User
    {
        $user = $this->tokens->redeem($input->token, EmailToken::PURPOSE_RESET) ?? throw AccountException::invalidToken();
        $user->setPassword($this->hasher->hashPassword($user, $input->password));
        $user->markEmailVerified($this->clock->now());
        $user->endAllSessions();
        $this->audit->record(AuditType::PASSWORD_RESET, $user, $user);
        $this->em->flush();

        return $user;
    }

    /**
     * Sets the new password and ends every session. The caller keeps the current session signed
     * in by storing the changed account in it.
     *
     * @throws AccountException when the current password is wrong
     */
    public function changePassword(User $user, PasswordChangeInput $input): void
    {
        if (!$this->hasher->isPasswordValid($user, $input->currentPassword)) {
            $this->audit->recordNow(AuditType::PASSWORD_CHANGE_FAILED, $user, $user);

            throw AccountException::wrongPassword();
        }
        $user->setPassword($this->hasher->hashPassword($user, $input->password));
        $user->endAllSessions();
        $this->audit->record(AuditType::PASSWORD_CHANGED, $user, $user);
        $this->em->flush();
    }

    /** Market moves name this account's captains unless hidden (docs/economy.md#market-moves). */
    public function setMarketNameHidden(User $user, bool $hidden): void
    {
        if ($user->isMarketNameHidden() === $hidden) {
            return;
        }
        $user->setMarketNameHidden($hidden);
        $this->audit->record(AuditType::MARKET_NAME, $user, $user, ['hidden' => $hidden]);
        $this->em->flush();
    }

    public function endAllSessions(User $user): void
    {
        $user->endAllSessions();
        $this->audit->record(AuditType::SESSIONS_ENDED, $user, $user);
        $this->em->flush();
    }

    public static function normalizeDisplayName(string $name): string
    {
        return (string) preg_replace('/\s+/u', ' ', trim($name));
    }
}
