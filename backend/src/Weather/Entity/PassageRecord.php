<?php

declare(strict_types=1);

namespace App\Weather\Entity;

use Doctrine\DBAL\Types\Types;
use Doctrine\ORM\Mapping as ORM;

/** Schema mapping only. FleetArchive reads and writes compressed blocks with DBAL. */
#[ORM\Entity(readOnly: true)]
#[ORM\Table(name: 'npc_passage')]
#[ORM\Index(name: 'idx_passage_time', columns: ['effective_ms'])]
class PassageRecord
{
    #[ORM\Id]
    #[ORM\Column(type: Types::SMALLINT, options: ['unsigned' => true])]
    public int $blockId = 0;

    #[ORM\Id]
    #[ORM\Column(type: Types::BIGINT)]
    public int $effectiveMs = 0;

    #[ORM\Column(type: Types::BLOB, length: 16777215)]
    public mixed $fleet;

    #[ORM\Column(type: Types::BLOB, length: 65535)]
    public mixed $carriers;

    #[ORM\Column(type: Types::BLOB, length: 16777215)]
    public mixed $clocks;
}
