<?php

declare(strict_types=1);

namespace App\Entity;

use Doctrine\DBAL\Types\Types;
use Doctrine\ORM\Mapping as ORM;

/**
 * Units of one commodity in the hold or the entrepot. Rows with zero units are deleted. Written
 * with DBAL; mapped for schema validation only.
 */
#[ORM\Entity]
#[ORM\Table(name: 'captain_cargo')]
class CaptainCargo
{
    #[ORM\Id]
    #[ORM\ManyToOne]
    #[ORM\JoinColumn(name: 'captain_id', nullable: false, onDelete: 'CASCADE')]
    private Captain $captain;

    /** @var 'hold'|'entrepot' */
    #[ORM\Id]
    #[ORM\Column(type: Types::ENUM, options: ['values' => ['hold', 'entrepot']])]
    private string $store;

    #[ORM\Id]
    #[ORM\Column(length: 32)]
    private string $commodityId;

    #[ORM\Column(type: Types::INTEGER, options: ['unsigned' => true])]
    private int $units = 0;

    /** What the units cost in soldi by the average-cost method; null for cargo held before costs were kept. */
    #[ORM\Column(type: Types::BIGINT, nullable: true, options: ['unsigned' => true])]
    private ?int $costMinor = null;

    /** @param 'hold'|'entrepot' $store */
    private function __construct(Captain $captain, string $store, string $commodityId)
    {
        $this->captain = $captain;
        $this->store = $store;
        $this->commodityId = $commodityId;
    }
}
