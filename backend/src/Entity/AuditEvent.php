<?php

declare(strict_types=1);

namespace App\Entity;

use App\Repository\AuditEventRepository;
use Doctrine\DBAL\Types\Types;
use Doctrine\ORM\Mapping as ORM;

/**
 * Security and administration log shown in the admin panel. Rows are kept for
 * app.audit.retention_days and then deleted by the cron command. The user columns are set to
 * NULL when an account is deleted; the label keeps the captain name for the remaining days.
 */
#[ORM\Entity(repositoryClass: AuditEventRepository::class)]
#[ORM\Table(name: 'audit_event')]
#[ORM\Index(name: 'idx_audit_occurred', columns: ['occurred_at'])]
#[ORM\Index(name: 'idx_audit_type_occurred', columns: ['type', 'occurred_at'])]
#[ORM\Index(name: 'idx_audit_subject', columns: ['subject_id', 'id'])]
#[ORM\Index(name: 'idx_audit_actor', columns: ['actor_id', 'id'])]
class AuditEvent
{
    #[ORM\Id]
    #[ORM\GeneratedValue]
    #[ORM\Column(type: Types::BIGINT, options: ['unsigned' => true])]
    private ?int $id = null;

    /** @param array<string, scalar|null> $context */
    public function __construct(
        #[ORM\Column(type: Types::DATETIME_IMMUTABLE)]
        private \DateTimeImmutable $occurredAt,
        #[ORM\Column(length: 48)]
        private string $type,
        #[ORM\ManyToOne]
        #[ORM\JoinColumn(nullable: true, onDelete: 'SET NULL')]
        private ?User $actor,
        #[ORM\ManyToOne]
        #[ORM\JoinColumn(nullable: true, onDelete: 'SET NULL')]
        private ?User $subject,
        #[ORM\Column(length: 64, nullable: true)]
        private ?string $subjectLabel,
        #[ORM\Column(length: 45, nullable: true)]
        private ?string $ip,
        #[ORM\Column(type: Types::JSON)]
        private array $context = [],
    ) {
    }

    public function getId(): ?int
    {
        return $this->id;
    }

    public function getOccurredAt(): \DateTimeImmutable
    {
        return $this->occurredAt;
    }

    public function getType(): string
    {
        return $this->type;
    }

    public function getActor(): ?User
    {
        return $this->actor;
    }

    public function getSubject(): ?User
    {
        return $this->subject;
    }

    public function getSubjectLabel(): ?string
    {
        return $this->subjectLabel;
    }

    public function getIp(): ?string
    {
        return $this->ip;
    }

    /** @return array<string, scalar|null> */
    public function getContext(): array
    {
        return $this->context;
    }
}
