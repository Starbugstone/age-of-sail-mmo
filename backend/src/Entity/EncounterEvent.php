<?php

declare(strict_types=1);

namespace App\Entity;

use Doctrine\DBAL\Types\Types;
use Doctrine\ORM\Mapping as ORM;

#[ORM\Entity(readOnly: true)]
class EncounterEvent
{
    #[ORM\Id]
    #[ORM\ManyToOne]
    #[ORM\JoinColumn(name: 'starts_ms', referencedColumnName: 'starts_ms', nullable: false, onDelete: 'CASCADE')]
    private Encounter $encounter;

    #[ORM\Id]
    #[ORM\Column(type: Types::INTEGER, options: ['unsigned' => true])]
    private int $seq = 0;

    #[ORM\Column(type: Types::BIGINT)]
    private int $atMs = 0;

    /** @var array<string,mixed> */
    #[ORM\Column(type: Types::JSON)]
    private array $event = [];

    private function __construct(Encounter $encounter)
    {
        $this->encounter = $encounter;
    }
}
