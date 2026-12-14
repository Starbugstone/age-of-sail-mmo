<?php

declare(strict_types=1);

namespace App\Entity;

use Doctrine\DBAL\Types\Types;
use Doctrine\ORM\Mapping as ORM;

/** Sparse history of admin orders. The first override retires the generated slot. */
#[ORM\Entity]
#[ORM\Index(name: 'idx_original_route', columns: ['original_route'])]
#[ORM\Index(name: 'idx_assigned_route', columns: ['route_id', 'until_ms'])]
#[ORM\Index(name: 'idx_merchant_name', columns: ['name', 'until_ms'])]
class MerchantAssignment
{
    #[ORM\Id]
    #[ORM\Column]
    private int $npcId = 0;
    #[ORM\Id]
    #[ORM\Column]
    private int $revision = 0;
    #[ORM\Column(nullable: true)]
    private ?int $originalRoute = null;
    #[ORM\Column(nullable: true)]
    private ?int $routeId = null;
    #[ORM\Column(length: 48)]
    private string $name = '';
    #[ORM\Column(length: 32)]
    private string $hullId = '';
    #[ORM\Column(type: Types::BIGINT)]
    private int $phaseMs = 0;
    #[ORM\Column(type: Types::BIGINT)]
    private int $sinceMs = 0;
    #[ORM\Column(type: Types::BIGINT, nullable: true)]
    private ?int $untilMs = null;
    #[ORM\Column]
    private bool $trades = false;

    private function __construct()
    {
    }
}
