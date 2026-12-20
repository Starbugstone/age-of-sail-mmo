<?php

declare(strict_types=1);

namespace App\Entity;

use Doctrine\DBAL\Types\Types;
use Doctrine\ORM\Mapping as ORM;

/** DBAL locks the two small ship records together. Deleting either actor also erases the duel. */
#[ORM\Entity(readOnly: true)]
#[ORM\Index(name: 'idx_duel_expires', columns: ['expires_ms'])]
#[ORM\Index(name: 'idx_duel_challenger', columns: ['challenger_id'])]
#[ORM\Index(name: 'idx_duel_defender', columns: ['defender_id'])]
class Duel
{
    #[ORM\Id]
    #[ORM\GeneratedValue]
    #[ORM\Column(options: ['unsigned' => true])]
    private ?int $id = null;

    #[ORM\ManyToOne]
    #[ORM\JoinColumn(nullable: false, onDelete: 'CASCADE')]
    private MovementActor $challenger;

    #[ORM\ManyToOne]
    #[ORM\JoinColumn(nullable: false, onDelete: 'CASCADE')]
    private MovementActor $defender;

    #[ORM\Column(type: Types::BIGINT)]
    private int $expiresMs = 0;

    #[ORM\Column(type: Types::BIGINT, nullable: true)]
    private ?int $resolvedMs = null;

    /** @var array<string,mixed> */
    #[ORM\Column(type: Types::JSON)]
    private array $state = [];

    private function __construct(MovementActor $challenger, MovementActor $defender)
    {
        $this->challenger = $challenger;
        $this->defender = $defender;
    }
}
