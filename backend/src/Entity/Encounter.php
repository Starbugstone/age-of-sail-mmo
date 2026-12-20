<?php

declare(strict_types=1);

namespace App\Entity;

use Doctrine\DBAL\Types\Types;
use Doctrine\ORM\Mapping as ORM;

#[ORM\Entity(readOnly: true)]
#[ORM\Index(name: 'idx_encounter_due', columns: ['resolved_ms', 'ends_ms'])]
class Encounter
{
    #[ORM\Id]
    #[ORM\Column(type: Types::BIGINT)]
    private int $startsMs = 0;

    #[ORM\Column(type: Types::BIGINT)]
    private int $endsMs = 0;

    #[ORM\Column(type: Types::BIGINT, nullable: true)]
    private ?int $resolvedMs = null;

    /** @var array<string,mixed> */
    #[ORM\Column(type: Types::JSON)]
    private array $state = [];

    private function __construct()
    {
    }
}
