<?php

declare(strict_types=1);

namespace App\Entity;

use Doctrine\DBAL\Types\Types;
use Doctrine\ORM\Mapping as ORM;

/**
 * One applied economy command, keyed by the client's idempotency key. A replay of the same key
 * and request hash returns the stored response. Rejected commands are not stored. Written with
 * DBAL; mapped for schema validation only.
 */
#[ORM\Entity]
#[ORM\Table(name: 'action_receipt')]
#[ORM\UniqueConstraint(name: 'uniq_receipt_command', columns: ['captain_id', 'command_id'])]
#[ORM\Index(name: 'idx_receipt_recent', columns: ['captain_id', 'id'])]
#[ORM\Index(name: 'idx_receipt_kind_recent', columns: ['captain_id', 'command', 'id'])]
#[ORM\Index(name: 'idx_receipt_command_time', columns: ['command', 'created_at'])]
class ActionReceipt
{
    #[ORM\Id]
    #[ORM\GeneratedValue]
    #[ORM\Column(type: Types::BIGINT, options: ['unsigned' => true])]
    private ?int $id = null;

    #[ORM\ManyToOne]
    #[ORM\JoinColumn(name: 'captain_id', nullable: false, onDelete: 'CASCADE')]
    private Captain $captain;

    #[ORM\Column(length: 64)]
    private string $commandId;

    #[ORM\Column(length: 32)]
    private string $command = '';

    /** SHA-256 of the canonical command and parameters. */
    #[ORM\Column(type: Types::BINARY, length: 32, options: ['fixed' => true])]
    private string $requestHash = '';

    /** @var array<string, mixed> */
    #[ORM\Column(type: Types::JSON)]
    private array $response = [];

    #[ORM\Column(type: Types::INTEGER, options: ['unsigned' => true])]
    private int $revisionAfter = 0;

    #[ORM\Column(type: Types::DATETIME_IMMUTABLE)]
    private \DateTimeImmutable $createdAt;

    private function __construct(Captain $captain, string $commandId, \DateTimeImmutable $at)
    {
        $this->captain = $captain;
        $this->commandId = $commandId;
        $this->createdAt = $at;
    }
}
