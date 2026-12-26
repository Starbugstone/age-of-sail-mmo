<?php

declare(strict_types=1);

namespace App\Entity;

use App\Repository\UserRepository;
use Doctrine\DBAL\Types\Types;
use Doctrine\ORM\Mapping as ORM;
use Symfony\Component\Security\Core\User\EquatableInterface;
use Symfony\Component\Security\Core\User\PasswordAuthenticatedUserInterface;
use Symfony\Component\Security\Core\User\UserInterface;

/**
 * A player account. The email is stored lower-cased; MariaDB's case-insensitive collation also
 * makes the captain name unique regardless of case.
 */
#[ORM\Entity(repositoryClass: UserRepository::class)]
#[ORM\Table(name: 'user_account')]
#[ORM\UniqueConstraint(name: 'uniq_user_email', columns: ['email'])]
#[ORM\UniqueConstraint(name: 'uniq_user_display_name', columns: ['display_name'])]
#[ORM\Index(name: 'idx_user_created_at', columns: ['created_at'])]
class User implements UserInterface, PasswordAuthenticatedUserInterface, EquatableInterface
{
    public const ROLE_ADMIN = 'ROLE_ADMIN';

    #[ORM\Id]
    #[ORM\GeneratedValue]
    #[ORM\Column(type: Types::INTEGER, options: ['unsigned' => true])]
    private ?int $id = null;

    #[ORM\Column(length: 180)]
    private string $email;

    #[ORM\Column(length: 24)]
    private string $displayName;

    #[ORM\Column]
    private string $password = '';

    /** @var list<string> */
    #[ORM\Column(type: Types::JSON)]
    private array $roles = [];

    #[ORM\Column(type: Types::DATETIME_IMMUTABLE)]
    private \DateTimeImmutable $createdAt;

    #[ORM\Column(type: Types::DATETIME_IMMUTABLE, nullable: true)]
    private ?\DateTimeImmutable $emailVerifiedAt = null;

    #[ORM\Column(type: Types::DATETIME_IMMUTABLE, nullable: true)]
    private ?\DateTimeImmutable $lastLoginAt = null;

    #[ORM\Column(type: Types::DATETIME_IMMUTABLE, nullable: true)]
    private ?\DateTimeImmutable $suspendedAt = null;

    #[ORM\Column(length: 255, nullable: true)]
    private ?string $suspensionReason = null;

    /** Incremented to end every session of this account (force logout, suspension, password change). */
    #[ORM\Column(type: Types::INTEGER, options: ['unsigned' => true, 'default' => 1])]
    private int $sessionVersion = 1;

    /**
     * The captain this account plays (a captain.id of this account), null before the first one.
     * No foreign key: captain.user_id already cascades the other way (docs/captains.md#storage).
     */
    #[ORM\Column(type: Types::INTEGER, nullable: true, options: ['unsigned' => true])]
    private ?int $activeCaptainId = null;

    /** Most captains this account may have; null follows the global setting (docs/captains.md#limits). */
    #[ORM\Column(type: Types::SMALLINT, nullable: true, options: ['unsigned' => true])]
    private ?int $captainLimit = null;

    /**
     * The market moves feed names this account's captains unless the player opted out; then they
     * appear as "a merchant" (docs/economy.md#market-moves). Read when the feed is served.
     */
    #[ORM\Column(options: ['default' => false])]
    private bool $marketNameHidden = false;

    #[ORM\Column(options: ['default' => false])]
    private bool $soundMuted = false;

    #[ORM\Column(type: Types::SMALLINT, options: ['unsigned' => true, 'default' => 60])]
    private int $soundVolume = 60;

    #[ORM\Column(type: Types::SMALLINT, options: ['unsigned' => true, 'default' => 100])]
    private int $soundAmbient = 100;

    #[ORM\Column(type: Types::SMALLINT, options: ['unsigned' => true, 'default' => 100])]
    private int $soundEffects = 100;

    #[ORM\Column(type: Types::INTEGER, options: ['unsigned' => true, 'default' => 0])]
    private int $soundRevision = 0;

    public function __construct(string $email, string $displayName, \DateTimeImmutable $createdAt)
    {
        $this->email = $email;
        $this->displayName = $displayName;
        $this->createdAt = $createdAt;
    }

    public function isMarketNameHidden(): bool
    {
        return $this->marketNameHidden;
    }

    public function setMarketNameHidden(bool $hidden): void
    {
        $this->marketNameHidden = $hidden;
    }

    public function getId(): ?int
    {
        return $this->id;
    }

    public function getEmail(): string
    {
        return $this->email;
    }

    public function getDisplayName(): string
    {
        return $this->displayName;
    }

    public function getUserIdentifier(): string
    {
        if ('' === $this->email) {
            throw new \LogicException('An account always has an email address.');
        }

        return $this->email;
    }

    public function getPassword(): string
    {
        return $this->password;
    }

    public function setPassword(string $hash): void
    {
        $this->password = $hash;
    }

    /** @return list<string> */
    public function getRoles(): array
    {
        return array_values(array_unique([...$this->roles, 'ROLE_USER']));
    }

    /**
     * Required by Symfony 7.4's UserInterface and removed in Symfony 8. The entity keeps no
     * plain-text password, so there is nothing to erase.
     */
    #[\Deprecated]
    public function eraseCredentials(): void
    {
    }

    public function isAdmin(): bool
    {
        return \in_array(self::ROLE_ADMIN, $this->roles, true);
    }

    public function setAdmin(bool $admin): void
    {
        $roles = array_values(array_filter($this->roles, static fn (string $r): bool => self::ROLE_ADMIN !== $r));
        if ($admin) {
            $roles[] = self::ROLE_ADMIN;
        }
        $this->roles = $roles;
    }

    public function getCreatedAt(): \DateTimeImmutable
    {
        return $this->createdAt;
    }

    public function getEmailVerifiedAt(): ?\DateTimeImmutable
    {
        return $this->emailVerifiedAt;
    }

    public function isEmailVerified(): bool
    {
        return null !== $this->emailVerifiedAt;
    }

    public function markEmailVerified(\DateTimeImmutable $at): void
    {
        $this->emailVerifiedAt ??= $at;
    }

    public function getLastLoginAt(): ?\DateTimeImmutable
    {
        return $this->lastLoginAt;
    }

    public function recordLogin(\DateTimeImmutable $at): void
    {
        $this->lastLoginAt = $at;
    }

    public function getSuspendedAt(): ?\DateTimeImmutable
    {
        return $this->suspendedAt;
    }

    public function getSuspensionReason(): ?string
    {
        return $this->suspensionReason;
    }

    public function isSuspended(): bool
    {
        return null !== $this->suspendedAt;
    }

    public function suspend(\DateTimeImmutable $at, string $reason): void
    {
        $this->suspendedAt = $at;
        $this->suspensionReason = $reason;
        $this->endAllSessions();
    }

    public function unsuspend(): void
    {
        $this->suspendedAt = null;
        $this->suspensionReason = null;
    }

    /** The account's captains are gone (App\Account\ProgressReset): it has none to play, and open game tabs end. */
    public function startOver(): void
    {
        $this->activeCaptainId = null;
        $this->endAllSessions();
    }

    public function getActiveCaptainId(): ?int
    {
        return $this->activeCaptainId;
    }

    public function getCaptainLimit(): ?int
    {
        return $this->captainLimit;
    }

    public function setCaptainLimit(?int $limit): void
    {
        $this->captainLimit = $limit;
    }

    public function getSessionVersion(): int
    {
        return $this->sessionVersion;
    }

    /** @return array{muted: bool, volume: int, ambient: int, effects: int, revision: int} */
    public function soundPreferences(): array
    {
        return [
            'muted' => $this->soundMuted,
            'volume' => $this->soundVolume,
            'ambient' => $this->soundAmbient,
            'effects' => $this->soundEffects,
            'revision' => $this->soundRevision,
        ];
    }

    public function endAllSessions(): void
    {
        ++$this->sessionVersion;
    }

    /**
     * Called when a session is refreshed: a changed password hash or session version, a
     * suspension or an unconfirmed address logs the stored token out on its next request. The
     * last two repeat UserChecker on every request, which Symfony 8's user_checker_on_refresh
     * firewall option did and Symfony 7.4 lacks.
     */
    public function isEqualTo(UserInterface $user): bool
    {
        return $user instanceof self
            && $user->id === $this->id
            && $user->email === $this->email
            && self::samePassword($user->password, $this->password)
            && $user->sessionVersion === $this->sessionVersion
            && !$this->isSuspended() && !$user->isSuspended()
            && $this->isEmailVerified() && $user->isEmailVerified();
    }

    /** One side may be the crc32c digest that __serialize() keeps in the session. */
    private static function samePassword(string $a, string $b): bool
    {
        return hash_equals($a, $b) || hash_equals(hash('crc32c', $a), $b) || hash_equals($a, hash('crc32c', $b));
    }

    /** @return array<string, mixed> */
    public function __serialize(): array
    {
        // The session stores a hash of the password hash, never the hash itself.
        return [
            'id' => $this->id,
            'email' => $this->email,
            'displayName' => $this->displayName,
            'password' => hash('crc32c', $this->password),
            'roles' => $this->roles,
            'sessionVersion' => $this->sessionVersion,
            'createdAt' => $this->createdAt,
            'emailVerifiedAt' => $this->emailVerifiedAt,
            'suspendedAt' => $this->suspendedAt,
        ];
    }

    /** @param array<string, mixed> $data */
    public function __unserialize(array $data): void
    {
        $this->id = \is_int($data['id'] ?? null) ? $data['id'] : null;
        $this->email = (string) ($data['email'] ?? '');
        $this->displayName = (string) ($data['displayName'] ?? '');
        $this->password = (string) ($data['password'] ?? '');
        $roles = $data['roles'] ?? [];
        $this->roles = \is_array($roles) ? array_values(array_map('strval', $roles)) : [];
        $this->sessionVersion = (int) ($data['sessionVersion'] ?? 0);
        $createdAt = $data['createdAt'] ?? null;
        $this->createdAt = $createdAt instanceof \DateTimeImmutable ? $createdAt : new \DateTimeImmutable('@0');
        $verifiedAt = $data['emailVerifiedAt'] ?? null;
        $this->emailVerifiedAt = $verifiedAt instanceof \DateTimeImmutable ? $verifiedAt : null;
        $suspendedAt = $data['suspendedAt'] ?? null;
        $this->suspendedAt = $suspendedAt instanceof \DateTimeImmutable ? $suspendedAt : null;
    }
}
