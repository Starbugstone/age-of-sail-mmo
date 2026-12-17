<?php

declare(strict_types=1);

namespace App\Entity;

use Doctrine\DBAL\Types\Types;
use Doctrine\ORM\Mapping as ORM;

/** Written through DBAL. */
#[ORM\Entity]
#[ORM\Index(name: 'idx_stock_change_time', columns: ['changed_ms'])]
class MarketStockChange
{
    #[ORM\Id]
    #[ORM\Column(length: 32)]
    private string $portId = '';

    #[ORM\Id]
    #[ORM\Column(length: 32)]
    private string $commodityId = '';

    #[ORM\Id]
    #[ORM\Column(type: Types::BIGINT)]
    private int $changedMs = 0;

    /** @var array<string,mixed> */
    #[ORM\Column(type: Types::JSON)]
    private array $previousState = [];

    private function __construct()
    {
    }
}
