<?php

declare(strict_types=1);

namespace App\Entity;

use Doctrine\DBAL\Types\Types;
use Doctrine\ORM\Mapping as ORM;

/** A captain's stories in one row: what waits, what was decided, what was found. Written through DBAL (App\Story\StoryStore). */
#[ORM\Entity]
class CaptainStory
{
    #[ORM\Id]
    #[ORM\OneToOne]
    #[ORM\JoinColumn(nullable: false, onDelete: 'CASCADE')]
    private Captain $captain;

    /** One more for every change, so a browser can tell a page it already has. */
    #[ORM\Column(options: ['unsigned' => true])]
    private int $version = 0;

    /** Decides this captain's offers and ends. Never sent to a browser. */
    #[ORM\Column(options: ['unsigned' => true])]
    private int $seed;

    /** @var array<string,mixed> offers made, the open one, promises and the times of the next offers */
    #[ORM\Column(type: Types::JSON)]
    private array $progress = [];

    /** @var list<array{string,string,int,int,string}> encounter, choice, end, UTC ms, nearest port */
    #[ORM\Column(type: Types::JSON)]
    private array $done = [];

    /** @var array<string,int> named place or great port => UTC ms */
    #[ORM\Column(type: Types::JSON)]
    private array $finds = [];

    /** One ornament code per slot, or empty: what every other ship sees. */
    #[ORM\Column(length: 24)]
    private string $dress = '';

    private function __construct(Captain $captain, int $seed)
    {
        $this->captain = $captain;
        $this->seed = $seed;
    }
}
