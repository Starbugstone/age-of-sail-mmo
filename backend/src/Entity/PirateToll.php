<?php

declare(strict_types=1);

namespace App\Entity;

use Doctrine\DBAL\Types\Types;
use Doctrine\ORM\Mapping as ORM;

/**
 * One NPC patrol's toll demand on one captain (docs/piracy.md). Written with DBAL; mapped for
 * schema validation only.
 */
#[ORM\Entity]
#[ORM\Table(name: 'pirate_toll')]
class PirateToll
{
    #[ORM\Id]
    #[ORM\ManyToOne]
    #[ORM\JoinColumn(name: 'captain_id', nullable: false, onDelete: 'CASCADE')]
    private Captain $captain;

    #[ORM\Id]
    #[ORM\Column(type: Types::INTEGER, options: ['unsigned' => true])]
    private int $npcId;

    #[ORM\Column(type: Types::BIGINT)]
    private int $issuedMs = 0;

    #[ORM\Column(type: Types::BIGINT)]
    private int $deadlineMs = 0;

    #[ORM\Column(type: Types::BIGINT, options: ['unsigned' => true])]
    private int $amountMinor = 0;

    #[ORM\Column(length: 16)]
    private string $status = 'open';

    #[ORM\Column(type: Types::BIGINT)]
    private int $untilMs = 0;

    private function __construct(Captain $captain, int $npcId)
    {
        $this->captain = $captain;
        $this->npcId = $npcId;
    }
}
