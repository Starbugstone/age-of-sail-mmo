<?php

declare(strict_types=1);

namespace App\Entity;

use Doctrine\DBAL\Types\Types;
use Doctrine\ORM\Mapping as ORM;

/**
 * Append-only movement of silver or cargo for one captain, written in the same transaction as
 * the balance it changes. Never updated. Invariants: backend/README.md#ledger-invariants.
 * Written with DBAL (App\Economy\Ledger); mapped for schema validation only.
 */
#[ORM\Entity]
#[ORM\Table(name: 'ledger_entry')]
#[ORM\Index(name: 'idx_ledger_captain', columns: ['captain_id', 'account', 'asset', 'id'])]
#[ORM\Index(name: 'idx_ledger_receipt', columns: ['receipt_id'])]
class LedgerEntry
{
    #[ORM\Id]
    #[ORM\GeneratedValue]
    #[ORM\Column(type: Types::BIGINT, options: ['unsigned' => true])]
    private ?int $id = null;

    #[ORM\ManyToOne]
    #[ORM\JoinColumn(name: 'captain_id', nullable: false, onDelete: 'CASCADE')]
    private Captain $captain;

    #[ORM\ManyToOne]
    #[ORM\JoinColumn(name: 'receipt_id', nullable: false, onDelete: 'CASCADE')]
    private ActionReceipt $receipt;

    /** @var 'purse'|'hold'|'entrepot' */
    #[ORM\Column(type: Types::ENUM, options: ['values' => ['purse', 'hold', 'entrepot']])]
    private string $account = 'purse';

    /** "silver" or a commodity id. */
    #[ORM\Column(length: 32)]
    private string $asset = '';

    #[ORM\Column(type: Types::BIGINT)]
    private int $delta = 0;

    #[ORM\Column(type: Types::BIGINT, options: ['unsigned' => true])]
    private int $balanceAfter = 0;

    /** "grant:start", "market:<settlement>", "yard:<settlement>", "store:transfer"... */
    #[ORM\Column(length: 48)]
    private string $counterparty = '';

    #[ORM\Column(type: Types::DATETIME_IMMUTABLE)]
    private \DateTimeImmutable $occurredAt;

    private function __construct(Captain $captain, ActionReceipt $receipt, \DateTimeImmutable $at)
    {
        $this->captain = $captain;
        $this->receipt = $receipt;
        $this->occurredAt = $at;
    }
}
