<?php

declare(strict_types=1);

namespace App\Entity;

use Doctrine\DBAL\Types\Types;
use Doctrine\ORM\Mapping as ORM;

/**
 * One entry of the public market moves feed (docs/economy.md#market-moves). An `order` entry is
 * written by the trade transaction that committed its receipt, at most once per receipt; an `event`
 * entry is written by the cron once a regional market event has started, at most once per
 * `event_key` (App\Market\RegionalEvents). Written and read with DBAL (App\Market\MarketMoves); mapped
 * for schema validation only. The captain's name is not stored: the feed reads it, and the
 * account's opt-out, when it is served.
 */
#[ORM\Entity]
#[ORM\Table(name: 'market_move')]
#[ORM\UniqueConstraint(name: 'uniq_move_receipt', columns: ['receipt_id'])]
#[ORM\UniqueConstraint(name: 'uniq_move_event', columns: ['event_key'])]
#[ORM\Index(name: 'idx_move_commodity', columns: ['commodity_id', 'id'])]
#[ORM\Index(name: 'idx_move_created', columns: ['created_at'])]
class MarketMove
{
    #[ORM\Id]
    #[ORM\GeneratedValue]
    #[ORM\Column(type: Types::BIGINT, options: ['unsigned' => true])]
    private ?int $id = null;

    /** `order` or `event`. */
    #[ORM\Column(length: 16)]
    private string $kind;

    /** The committed trade receipt this order entry reports; null for an event. */
    #[ORM\ManyToOne]
    #[ORM\JoinColumn(name: 'receipt_id', nullable: true, onDelete: 'CASCADE')]
    private ?ActionReceipt $receipt = null;

    #[ORM\ManyToOne]
    #[ORM\JoinColumn(name: 'captain_id', nullable: true, onDelete: 'CASCADE')]
    private ?Captain $captain = null;

    #[ORM\Column(length: 32, nullable: true)]
    private ?string $settlementId = null;

    #[ORM\Column(length: 32, nullable: true)]
    private ?string $commodityId = null;

    /** `buy` or `sell` for an order. */
    #[ORM\Column(length: 8, nullable: true)]
    private ?string $side = null;

    #[ORM\Column(type: Types::INTEGER, nullable: true, options: ['unsigned' => true])]
    private ?int $units = null;

    /** Posted mid price of one unit before and after the order, integer soldi. */
    #[ORM\Column(type: Types::INTEGER, nullable: true, options: ['unsigned' => true])]
    private ?int $priceBeforeMinor = null;

    #[ORM\Column(type: Types::INTEGER, nullable: true, options: ['unsigned' => true])]
    private ?int $priceAfterMinor = null;

    /** Signed price move in basis points (−1200 is −12%). */
    #[ORM\Column(type: Types::INTEGER, nullable: true)]
    private ?int $moveBp = null;

    #[ORM\Column(type: Types::DATETIME_IMMUTABLE)]
    private \DateTimeImmutable $createdAt;

    /** For an event: region/startDay/kind/good/startTick-endTick (RegionalEvents), unique; null for an order. */
    #[ORM\Column(length: 96, nullable: true)]
    private ?string $eventKey = null;

    private function __construct(string $kind, \DateTimeImmutable $at)
    {
        $this->kind = $kind;
        $this->createdAt = $at;
    }
}
