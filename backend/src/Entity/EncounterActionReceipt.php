<?php

declare(strict_types=1);

namespace App\Entity;

use Doctrine\DBAL\Types\Types;
use Doctrine\ORM\Mapping as ORM;

#[ORM\Entity(readOnly: true)]
#[ORM\UniqueConstraint(name: 'uniq_encounter_order', columns: ['starts_ms', 'actor_id', 'command_id'])]
class EncounterActionReceipt
{
    #[ORM\Id]
    #[ORM\GeneratedValue]
    #[ORM\Column(type: Types::BIGINT, options: ['unsigned' => true])]
    private ?int $id = null;

    #[ORM\ManyToOne]
    #[ORM\JoinColumn(name: 'starts_ms', referencedColumnName: 'starts_ms', nullable: false, onDelete: 'CASCADE')]
    #[ORM\JoinColumn(name: 'actor_id', referencedColumnName: 'actor_id', nullable: false, onDelete: 'CASCADE')]
    private EncounterParticipant $participant;

    #[ORM\Column(length: 64, options: ['charset' => 'ascii', 'collation' => 'ascii_bin'])]
    private string $commandId = '';

    #[ORM\Column(type: Types::BINARY, length: 32, options: ['fixed' => true])]
    private string $requestHash = '';

    /** @var array<string,mixed> */
    #[ORM\Column(type: Types::JSON)]
    private array $response = [];

    private function __construct(EncounterParticipant $participant)
    {
        $this->participant = $participant;
    }
}
