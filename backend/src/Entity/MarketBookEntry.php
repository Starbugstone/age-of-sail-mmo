<?php

declare(strict_types=1);

namespace App\Entity;

use Doctrine\DBAL\Types\Types;
use Doctrine\ORM\Mapping as ORM;

/** Written through DBAL. */
#[ORM\Entity]
class MarketBookEntry
{
    #[ORM\Id]
    #[ORM\ManyToOne]
    #[ORM\JoinColumn(nullable: false, onDelete: 'CASCADE')]
    private User $account;

    #[ORM\Id]
    #[ORM\Column(length: 32)]
    private string $portId = '';

    #[ORM\Column(type: Types::BIGINT)]
    private int $observedAt = 0;

    #[ORM\Column(length: 16)]
    private string $source = '';

    #[ORM\Column(length: 64, nullable: true)]
    private ?string $sourceRef = null;

    /** @var array<string,mixed> */
    #[ORM\Column(type: Types::JSON)]
    private array $snapshot = [];

    private function __construct(User $account)
    {
        $this->account = $account;
    }
}
