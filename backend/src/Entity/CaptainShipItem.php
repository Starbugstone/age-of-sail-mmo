<?php

declare(strict_types=1);

namespace App\Entity;

use Doctrine\DBAL\Types\Types;
use Doctrine\ORM\Mapping as ORM;

/** An owned hull or outfit. Written with DBAL; mapped for schema validation only. */
#[ORM\Entity]
#[ORM\Table(name: 'captain_ship_item')]
class CaptainShipItem
{
    #[ORM\Id]
    #[ORM\ManyToOne]
    #[ORM\JoinColumn(name: 'captain_id', nullable: false, onDelete: 'CASCADE')]
    private Captain $captain;

    #[ORM\Id]
    #[ORM\Column(length: 32)]
    private string $itemId;

    #[ORM\Column(type: Types::BIGINT, options: ['unsigned' => true])]
    private int $pricePaidMinor = 0;

    #[ORM\Column(type: Types::DATETIME_IMMUTABLE)]
    private \DateTimeImmutable $acquiredAt;

    #[ORM\Column(type: Types::SMALLINT, options: ['unsigned' => true, 'default' => 0])]
    private int $hullDamage = 0;

    #[ORM\Column(options: ['unsigned' => true, 'default' => 0])]
    private int $conditionRevision = 0;

    private function __construct(Captain $captain, string $itemId, \DateTimeImmutable $at)
    {
        $this->captain = $captain;
        $this->itemId = $itemId;
        $this->acquiredAt = $at;
    }
}
