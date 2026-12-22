<?php

declare(strict_types=1);

namespace App\Entity;

use Doctrine\DBAL\Types\Types;
use Doctrine\ORM\Mapping as ORM;

/** Something a captain did or saw for the first time. Written through DBAL (App\Log\LogStore). */
#[ORM\Entity]
class CaptainLogEntry
{
    #[ORM\Id]
    #[ORM\ManyToOne]
    #[ORM\JoinColumn(nullable: false, onDelete: 'CASCADE')]
    private CaptainLog $log;

    /** goal, port, landmark, place, species, outpost, good or ground. */
    #[ORM\Id]
    #[ORM\Column(length: 12)]
    private string $kind = '';

    #[ORM\Id]
    #[ORM\Column(length: 40)]
    private string $entryId = '';

    #[ORM\Column(type: Types::BIGINT)]
    private int $atMs = 0;

    /** The nearest port at the time, or null where only a receipt told of it. */
    #[ORM\Column(length: 32, nullable: true)]
    private ?string $nearPort = null;

    private function __construct(CaptainLog $log)
    {
        $this->log = $log;
    }
}
