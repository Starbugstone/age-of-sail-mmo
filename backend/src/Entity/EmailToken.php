<?php

declare(strict_types=1);

namespace App\Entity;

use App\Repository\EmailTokenRepository;
use Doctrine\DBAL\Types\Types;
use Doctrine\ORM\Mapping as ORM;

/**
 * A single-use link sent by email. Only the SHA-256 of the token is stored, so a database
 * read does not reveal a usable link.
 */
#[ORM\Entity(repositoryClass: EmailTokenRepository::class)]
#[ORM\Table(name: 'email_token')]
#[ORM\UniqueConstraint(name: 'uniq_email_token_hash', columns: ['token_hash'])]
#[ORM\Index(name: 'idx_email_token_expires', columns: ['expires_at'])]
class EmailToken
{
    public const PURPOSE_VERIFY = 'verify';
    public const PURPOSE_RESET = 'reset';

    #[ORM\Id]
    #[ORM\GeneratedValue]
    #[ORM\Column(type: Types::INTEGER, options: ['unsigned' => true])]
    private ?int $id = null;

    public function __construct(
        #[ORM\ManyToOne]
        #[ORM\JoinColumn(nullable: false, onDelete: 'CASCADE')]
        private User $user,
        #[ORM\Column(length: 16)]
        private string $purpose,
        #[ORM\Column(length: 64)]
        private string $tokenHash,
        #[ORM\Column(type: Types::DATETIME_IMMUTABLE)]
        private \DateTimeImmutable $expiresAt,
        #[ORM\Column(type: Types::DATETIME_IMMUTABLE)]
        private \DateTimeImmutable $createdAt,
    ) {
    }

    #[ORM\Column(type: Types::DATETIME_IMMUTABLE, nullable: true)]
    private ?\DateTimeImmutable $usedAt = null;

    public function getId(): ?int
    {
        return $this->id;
    }

    public function getUser(): User
    {
        return $this->user;
    }

    public function getPurpose(): string
    {
        return $this->purpose;
    }

    public function getCreatedAt(): \DateTimeImmutable
    {
        return $this->createdAt;
    }

    public function isUsable(\DateTimeImmutable $now): bool
    {
        return null === $this->usedAt && $now < $this->expiresAt;
    }

    public function markUsed(\DateTimeImmutable $at): void
    {
        $this->usedAt = $at;
    }
}
