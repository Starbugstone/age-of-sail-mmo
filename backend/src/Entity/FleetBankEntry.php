<?php

declare(strict_types=1);

namespace App\Entity;

use Doctrine\DBAL\Types\Types;
use Doctrine\ORM\Mapping as ORM;

#[ORM\Entity]
#[ORM\UniqueConstraint(name: 'uniq_bank_receipt', columns: ['receipt_id', 'counterparty'])]
class FleetBankEntry
{
    #[ORM\Id]
    #[ORM\ManyToOne]
    #[ORM\JoinColumn(name: 'user_id', nullable: false, onDelete: 'CASCADE')]
    private User $user;

    #[ORM\Id]
    #[ORM\Column(type: Types::BIGINT, options: ['unsigned' => true])]
    private int $revision;

    #[ORM\ManyToOne]
    #[ORM\JoinColumn(nullable: false, onDelete: 'CASCADE')]
    private ActionReceipt $receipt;

    #[ORM\Column(length: 24)]
    private string $counterparty;

    #[ORM\Column(type: Types::BIGINT)]
    private int $delta;

    #[ORM\Column(type: Types::BIGINT, options: ['unsigned' => true])]
    private int $balanceAfter;

    private function __construct(User $user, int $revision, ActionReceipt $receipt, string $counterparty, int $delta, int $balanceAfter)
    {
        $this->user = $user;
        $this->revision = $revision;
        $this->receipt = $receipt;
        $this->counterparty = $counterparty;
        $this->delta = $delta;
        $this->balanceAfter = $balanceAfter;
    }
}
