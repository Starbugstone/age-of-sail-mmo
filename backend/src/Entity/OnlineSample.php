<?php

declare(strict_types=1);

namespace App\Entity;

use Doctrine\DBAL\Types\Types;
use Doctrine\ORM\Mapping as ORM;

/** Players online at one cron run, for the admin activity chart. Pruned with the audit log. */
#[ORM\Entity]
#[ORM\Table(name: 'online_sample')]
class OnlineSample
{
    #[ORM\Id]
    #[ORM\Column(type: Types::DATETIME_IMMUTABLE)]
    private \DateTimeImmutable $sampledAt;

    #[ORM\Column(type: Types::INTEGER, options: ['unsigned' => true])]
    private int $online;

    #[ORM\Column(type: Types::INTEGER, options: ['unsigned' => true])]
    private int $atSea;

    private function __construct(\DateTimeImmutable $sampledAt, int $online, int $atSea)
    {
        $this->sampledAt = $sampledAt;
        $this->online = $online;
        $this->atSea = $atSea;
    }
}
