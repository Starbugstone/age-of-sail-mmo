<?php

declare(strict_types=1);

namespace App\Entity;

use Doctrine\DBAL\Types\Types;
use Doctrine\ORM\Mapping as ORM;

/** Schema mapping only. FleetBank in Economy writes the balance with DBAL. */
#[ORM\Entity]
class FleetBank
{
    #[ORM\Id]
    #[ORM\OneToOne]
    #[ORM\JoinColumn(nullable: false, onDelete: 'CASCADE')]
    private User $user;

    #[ORM\Column(type: Types::BIGINT, options: ['unsigned' => true, 'default' => 0])]
    private int $balanceMinor = 0;

    #[ORM\Column(type: Types::BIGINT, options: ['unsigned' => true, 'default' => 0])]
    private int $revision = 0;

    private function __construct(User $user)
    {
        $this->user = $user;
    }
}
