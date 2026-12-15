<?php

declare(strict_types=1);

namespace App\Entity;

use Doctrine\DBAL\Types\Types;
use Doctrine\ORM\Mapping as ORM;

/**
 * One market line's public prices at a half-hour tick, written by the cron only when they moved or
 * the line traded (docs/economy.md#price-history). Settlement `*` holds the map average of a good.
 * Volumes are the units captains bought from and sold to the market since the previous sample.
 * Written and read with DBAL (App\Market\MarketHistory); mapped for schema validation only.
 */
#[ORM\Entity(readOnly: true)]
#[ORM\Table(name: 'market_history')]
#[ORM\Index(name: 'idx_market_history_tick', columns: ['tick'])]
class MarketHistory
{
    #[ORM\Id]
    #[ORM\Column(length: 32)]
    private string $settlementId = '';
    #[ORM\Id]
    #[ORM\Column(length: 32)]
    private string $commodityId = '';
    #[ORM\Id]
    #[ORM\Column(type: Types::INTEGER, options: ['unsigned' => true])]
    private int $tick = 0;
    #[ORM\Column(type: Types::INTEGER, options: ['unsigned' => true])]
    private int $buyMinor = 0;
    #[ORM\Column(type: Types::INTEGER, options: ['unsigned' => true])]
    private int $sellMinor = 0;
    #[ORM\Column(type: Types::INTEGER, options: ['unsigned' => true])]
    private int $boughtUnits = 0;
    #[ORM\Column(type: Types::INTEGER, options: ['unsigned' => true])]
    private int $soldUnits = 0;

    private function __construct()
    {
    }
}
