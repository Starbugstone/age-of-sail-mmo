<?php

declare(strict_types=1);

namespace App\Entity;

use Doctrine\DBAL\Types\Types;
use Doctrine\ORM\Mapping as ORM;

/**
 * INTERIM: where the game client says the captain is moored, bounded by the passage time from
 * the last departure (docs/decisions.md 2026-12-13). Server movement's scene state replaces it.
 * Written with DBAL (App\Captain\ClaimedBerthLocation); mapped for schema validation only.
 */
#[ORM\Entity]
#[ORM\Table(name: 'captain_berth_claim')]
class CaptainBerthClaim
{
    #[ORM\Id]
    #[ORM\OneToOne]
    #[ORM\JoinColumn(name: 'captain_id', nullable: false, onDelete: 'CASCADE')]
    private Captain $captain;

    /** Settlement id; NULL at sea. */
    #[ORM\Column(length: 32, nullable: true)]
    private ?string $dockedAt = null;

    /** Settlement id or "spawn". */
    #[ORM\Column(length: 32)]
    private string $originId = 'spawn';

    /** UTC milliseconds of the last undock, or of the captain's creation. */
    #[ORM\Column(type: Types::BIGINT)]
    private int $departedAtMs = 0;

    /** Docks refused on the current leg; reset by the next undock. */
    #[ORM\Column(type: Types::INTEGER, options: ['unsigned' => true, 'default' => 0])]
    private int $rejectedDocks = 0;

    private function __construct(Captain $captain)
    {
        $this->captain = $captain;
    }
}
