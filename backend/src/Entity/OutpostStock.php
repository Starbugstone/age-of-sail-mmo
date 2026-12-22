<?php

declare(strict_types=1);

namespace App\Entity;

use Doctrine\ORM\Mapping as ORM;

/** One good in an outpost's store after its last sale (OutpostStore). An unsupplied store has no row. Written through DBAL. */
#[ORM\Entity]
class OutpostStock
{
    #[ORM\Id]
    #[ORM\Column(length: 32)]
    private string $outpostId = '';

    #[ORM\Id]
    #[ORM\Column(length: 32)]
    private string $commodityId = '';

    #[ORM\Column(options: ['unsigned' => true])]
    private int $units = 0;

    #[ORM\Column(options: ['unsigned' => true])]
    private int $tick = 0;

    private function __construct()
    {
    }
}
