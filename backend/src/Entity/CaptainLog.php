<?php

declare(strict_types=1);

namespace App\Entity;

use Doctrine\DBAL\Types\Types;
use Doctrine\ORM\Mapping as ORM;

/** A captain's log: its running totals and the last receipt it has counted. Written through DBAL (App\Log\LogStore). */
#[ORM\Entity]
class CaptainLog
{
    #[ORM\Id]
    #[ORM\GeneratedValue]
    #[ORM\Column(options: ['unsigned' => true])]
    private ?int $id = null;

    #[ORM\OneToOne]
    #[ORM\JoinColumn(nullable: false, onDelete: 'CASCADE')]
    private Captain $captain;

    #[ORM\Column(type: Types::BIGINT, options: ['unsigned' => true])]
    private int $receiptCursor = 0;

    /** @var array<string,int> */
    #[ORM\Column(type: Types::JSON)]
    private array $counters = [];

    /** @var list<array{ship:int,at:int}> crews hailed lately, at most 20 */
    #[ORM\Column(type: Types::JSON)]
    private array $hailed = [];

    #[ORM\Column(type: Types::BIGINT)]
    private int $updatedAtMs = 0;

    private function __construct(Captain $captain)
    {
        $this->captain = $captain;
    }
}
