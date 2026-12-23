<?php

declare(strict_types=1);

namespace App\Entity;

use Doctrine\DBAL\Types\Types;
use Doctrine\ORM\Mapping as ORM;

/** What all captains brought to one town in trouble (docs/town-crises.md). Written through DBAL (App\Crisis\CrisisStore). */
#[ORM\Entity]
class TownCrisis
{
    #[ORM\Id]
    #[ORM\Column(options: ['unsigned' => true])]
    private int $cycle = 0;

    #[ORM\Column(length: 32)]
    private string $portId = '';

    #[ORM\Column(length: 24)]
    private string $kind = '';

    #[ORM\Column(options: ['unsigned' => true])]
    private int $goal = 0;

    #[ORM\Column(options: ['unsigned' => true, 'default' => 0])]
    private int $delivered = 0;

    #[ORM\Column(options: ['unsigned' => true, 'default' => 0])]
    private int $fleets = 0;

    /** The half hour in which the goal was reached. */
    #[ORM\Column(nullable: true, options: ['unsigned' => true])]
    private ?int $metTick = null;

    /** The last receipt before this row was made: the audit expects only later sales in it. */
    #[ORM\Column(type: Types::BIGINT, options: ['unsigned' => true])]
    private int $afterReceipt = 0;

    private function __construct()
    {
    }
}
