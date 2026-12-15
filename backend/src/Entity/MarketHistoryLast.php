<?php

declare(strict_types=1);

namespace App\Entity;

use Doctrine\DBAL\Types\Types;
use Doctrine\ORM\Mapping as ORM;

/**
 * The latest market_history row of each line, kept in step by the cron so a sample compares
 * against it and prunes without grouping the whole history. Written and read with DBAL
 * (App\Market\MarketHistory); mapped for schema validation only.
 */
#[ORM\Entity(readOnly: true)]
#[ORM\Table(name: 'market_history_last')]
class MarketHistoryLast
{
    #[ORM\Id]
    #[ORM\Column(length: 32)]
    private string $settlementId = '';
    #[ORM\Id]
    #[ORM\Column(length: 32)]
    private string $commodityId = '';
    #[ORM\Column(type: Types::INTEGER, options: ['unsigned' => true])]
    private int $tick = 0;
    #[ORM\Column(type: Types::INTEGER, options: ['unsigned' => true])]
    private int $buyMinor = 0;
    #[ORM\Column(type: Types::INTEGER, options: ['unsigned' => true])]
    private int $sellMinor = 0;

    private function __construct()
    {
    }
}
