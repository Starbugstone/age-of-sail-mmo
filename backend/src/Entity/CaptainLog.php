<?php

declare(strict_types=1);

namespace App\Entity;

use Doctrine\DBAL\Types\Types;
use Doctrine\ORM\Mapping as ORM;

/** A captain's log in one row: discoveries, goals reached and running totals. Written through DBAL (App\Log\LogStore). */
#[ORM\Entity]
class CaptainLog
{
    #[ORM\Id]
    #[ORM\OneToOne]
    #[ORM\JoinColumn(nullable: false, onDelete: 'CASCADE')]
    private Captain $captain;

    /** One more for every change, so a browser can tell a log it already has. */
    #[ORM\Column(options: ['unsigned' => true])]
    private int $version = 0;

    #[ORM\Column(type: Types::BIGINT, options: ['unsigned' => true])]
    private int $receiptCursor = 0;

    /** @var array<string,int> */
    #[ORM\Column(type: Types::JSON)]
    private array $counters = [];

    /** @var list<array{ship:int,at:int}> crews hailed lately, at most 20 */
    #[ORM\Column(type: Types::JSON)]
    private array $hailed = [];

    /** @var list<array{string,string,int,?string}> kind, id, UTC ms, nearest port */
    #[ORM\Column(type: Types::JSON)]
    private array $entries = [];

    /** @var array<string, mixed>|null the commission in hand (App\Calling\TaskState, docs/commissions.md) */
    #[ORM\Column(type: Types::JSON, nullable: true)]
    private ?array $work = null;

    private function __construct(Captain $captain)
    {
        $this->captain = $captain;
    }
}
