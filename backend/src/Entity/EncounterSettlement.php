<?php

declare(strict_types=1);

namespace App\Entity;

use Doctrine\DBAL\Types\Types;
use Doctrine\ORM\Mapping as ORM;

#[ORM\Entity(readOnly: true)]
#[ORM\UniqueConstraint(name: 'uniq_encounter_settlement', columns: ['starts_ms', 'actor_id'])]
#[ORM\Index(name: 'idx_encounter_unpaid', columns: ['paid_ms', 'starts_ms'])]
class EncounterSettlement
{
    #[ORM\Id]
    #[ORM\GeneratedValue]
    #[ORM\Column(type: Types::BIGINT, options: ['unsigned' => true])]
    private ?int $id = null;

    #[ORM\ManyToOne]
    #[ORM\JoinColumn(name: 'starts_ms', referencedColumnName: 'starts_ms', nullable: false, onDelete: 'CASCADE')]
    #[ORM\JoinColumn(name: 'actor_id', referencedColumnName: 'actor_id', nullable: false, onDelete: 'CASCADE')]
    private EncounterParticipant $participant;

    #[ORM\Column(length: 16)]
    private string $status = '';

    #[ORM\Column(type: Types::INTEGER, options: ['unsigned' => true])]
    private int $shareMinor = 0;

    #[ORM\Column(type: Types::BIGINT, nullable: true)]
    private ?int $paidMs = null;

    private function __construct(EncounterParticipant $participant)
    {
        $this->participant = $participant;
    }
}
