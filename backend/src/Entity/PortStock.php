<?php

declare(strict_types=1);

namespace App\Entity;

use Doctrine\ORM\Mapping as ORM;

#[ORM\Entity]
class PortStock
{
    #[ORM\Id]
    #[ORM\Column(length: 32)]
    private string $settlementId = '';
    #[ORM\Id]
    #[ORM\Column(length: 32)]
    private string $commodityId = '';
    #[ORM\Column(options: ['unsigned' => true])]
    private int $units = 0;
    #[ORM\Column(options: ['unsigned' => true])]
    private int $tick = 0;

    #[ORM\Column(options: ['default' => 0])]
    private int $merchantFlow = 0;

    #[ORM\Column(nullable: true)]
    private ?int $priceStock = null;
    #[ORM\Column(nullable: true)]
    private ?int $baseMinor = null;
    #[ORM\Column(nullable: true)]
    private ?int $reserveUnits = null;
    #[ORM\Column(nullable: true)]
    private ?int $recoveryUnits = null;
    #[ORM\Column(options: ['default' => 0])]
    private int $revision = 0;

    /** Last sale on this line that lifted all-staple famine. No captain or price. */
    #[ORM\Column(type: 'bigint', nullable: true)]
    private ?int $reliefAtMs = null;

    private function __construct()
    {
    }
}
