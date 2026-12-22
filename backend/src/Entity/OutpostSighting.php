<?php

declare(strict_types=1);

namespace App\Entity;

use Doctrine\DBAL\Types\Types;
use Doctrine\ORM\Mapping as ORM;

/** The stores a fleet saw on its last visit to an outpost. Written through DBAL. */
#[ORM\Entity]
class OutpostSighting
{
    #[ORM\Id]
    #[ORM\ManyToOne]
    #[ORM\JoinColumn(nullable: false, onDelete: 'CASCADE')]
    private User $account;

    #[ORM\Id]
    #[ORM\Column(length: 32)]
    private string $outpostId = '';

    #[ORM\Column(type: Types::BIGINT)]
    private int $observedAt = 0;

    /** @var array<string,int> units by good */
    #[ORM\Column(type: Types::JSON)]
    private array $stock = [];

    private function __construct(User $account)
    {
        $this->account = $account;
    }
}
