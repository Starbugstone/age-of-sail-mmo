<?php

declare(strict_types=1);

namespace App\Entity;

use Doctrine\DBAL\Types\Types;
use Doctrine\ORM\Mapping as ORM;

/** Schema mapping for the account row managed by SignalService. */
#[ORM\Entity]
class FleetStanding
{
    #[ORM\Id]
    #[ORM\OneToOne]
    #[ORM\JoinColumn(nullable: false, onDelete: 'CASCADE')]
    private User $user;

    #[ORM\Column]
    private int $reputation = 0;

    #[ORM\Column]
    private int $paid = 0;

    #[ORM\Column]
    private int $signalSequence = 0;

    #[ORM\Column(type: Types::BIGINT)]
    private int $appliedAtMs = 0;

    /** @var list<array{targetId:int,appliedAtMs:int}> */
    #[ORM\Column(type: Types::JSON)]
    private array $recent = [];

    private function __construct(User $user)
    {
        $this->user = $user;
    }
}
