<?php

declare(strict_types=1);

namespace App\Entity;

use Doctrine\ORM\Mapping as ORM;

/** One fleet's part in a town crisis. Written through DBAL (App\Crisis\CrisisStore). */
#[ORM\Entity]
class TownCrisisHelp
{
    #[ORM\Id]
    #[ORM\ManyToOne]
    #[ORM\JoinColumn(name: 'cycle', referencedColumnName: 'cycle', nullable: false, onDelete: 'CASCADE')]
    private TownCrisis $crisis;

    #[ORM\Id]
    #[ORM\ManyToOne]
    #[ORM\JoinColumn(nullable: false, onDelete: 'CASCADE')]
    private User $user;

    #[ORM\Column(options: ['unsigned' => true])]
    private int $units = 0;

    private function __construct(TownCrisis $crisis, User $user)
    {
        $this->crisis = $crisis;
        $this->user = $user;
    }
}
