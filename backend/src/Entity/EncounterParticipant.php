<?php

declare(strict_types=1);

namespace App\Entity;

use Doctrine\DBAL\Types\Types;
use Doctrine\ORM\Mapping as ORM;

#[ORM\Entity(readOnly: true)]
#[ORM\Index(name: 'idx_encounter_actor', columns: ['actor_id'])]
#[ORM\Index(name: 'idx_encounter_attempt', columns: ['starts_ms', 'attempt', 'actor_id'])]
class EncounterParticipant
{
    #[ORM\Id]
    #[ORM\ManyToOne]
    #[ORM\JoinColumn(name: 'starts_ms', referencedColumnName: 'starts_ms', nullable: false, onDelete: 'CASCADE')]
    private Encounter $encounter;

    #[ORM\Id]
    #[ORM\ManyToOne]
    #[ORM\JoinColumn(name: 'actor_id', nullable: false, onDelete: 'CASCADE')]
    private MovementActor $actor;

    #[ORM\Column(options: ['unsigned' => true])]
    private int $attempt = 1;

    /** @var array<string,mixed> */
    #[ORM\Column(type: Types::JSON)]
    private array $state = [];

    private function __construct(Encounter $encounter, MovementActor $actor)
    {
        $this->encounter = $encounter;
        $this->actor = $actor;
    }
}
