<?php

declare(strict_types=1);

namespace App\Entity;

use Doctrine\DBAL\Types\Types;
use Doctrine\ORM\Mapping as ORM;

/**
 * One of an account's captains (at most the account's captain limit, docs/captains.md). The
 * account plays its active captain (user_account.active_captain_id). Written and read with DBAL
 * (App\Captain\CaptainStore, App\Economy\CaptainCommandRunner); the entity exists so migrations and
 * schema validation know the table. The row is the lock root of every captain-scoped mutation
 * (backend/README.md#lock-order). The migration adds CHECK constraints that Doctrine does not map.
 */
#[ORM\Entity]
#[ORM\Table(name: 'captain')]
#[ORM\Index(name: 'idx_captain_user', columns: ['user_id'])]
#[ORM\UniqueConstraint(name: 'uniq_captain_name', columns: ['name'])]
class Captain
{
    #[ORM\Id]
    #[ORM\GeneratedValue]
    #[ORM\Column(type: Types::INTEGER, options: ['unsigned' => true])]
    private ?int $id = null;

    #[ORM\ManyToOne]
    #[ORM\JoinColumn(name: 'user_id', nullable: false, onDelete: 'CASCADE')]
    private User $user;

    /** The name other players see; null for an account's first captain, which sails under the account's display name. */
    #[ORM\Column(length: 24, nullable: true)]
    private ?string $name = null;

    /** Settlement id the captain first joined the sea at; null for the chart spawn. */
    #[ORM\Column(length: 32, nullable: true)]
    private ?string $homePort = null;

    /** Integer soldi. Changes only through ledgered commands. */
    #[ORM\Column(type: Types::BIGINT, options: ['unsigned' => true])]
    private int $purseMinor = 0;

    #[ORM\Column(length: 32)]
    private string $activeHull = '';

    /** @var array<string, string|bool> */
    #[ORM\Column(type: Types::JSON)]
    private array $look = [];

    #[ORM\Column(type: Types::BOOLEAN, options: ['default' => true])]
    private bool $guideEnabled = true;

    #[ORM\Column(type: Types::INTEGER, options: ['unsigned' => true, 'default' => 0])]
    private int $guideOilUnits = 0;

    #[ORM\Column(type: Types::INTEGER, options: ['unsigned' => true, 'default' => 0])]
    private int $guideStoredOilUnits = 0;

    #[ORM\Column(type: Types::BIGINT, options: ['unsigned' => true, 'default' => 0])]
    private int $guideProfitMinor = 0;

    /**
     * Goods this captain watches in the market moves feed: a JSON list of commodity ids, at most
     * App\Market\MarketMoves::WATCH_LIMIT; null when none were chosen (docs/economy.md#market-moves).
     *
     * @var list<string>|null
     */
    #[ORM\Column(type: Types::JSON, nullable: true)]
    private ?array $watchedGoods = null;

    /** Highest market_move.id this captain has seen; the "while you were away" summary starts after it. */
    #[ORM\Column(type: Types::BIGINT, nullable: true, options: ['unsigned' => true])]
    private ?int $marketMovesSeenId = null;

    /**
     * The officers (App\Company\CompanyState, docs/ships-company.md); null until the first is found.
     *
     * @var array<string, mixed>|null
     */
    #[ORM\Column(type: Types::JSON, nullable: true)]
    private ?array $company = null;

    /**
     * Callings and traits (App\Calling\CallingRecord, docs/commissions.md); null until the first commission is done.
     *
     * @var array<string, mixed>|null
     */
    #[ORM\Column(type: Types::JSON, nullable: true)]
    private ?array $calling = null;

    /** +1 on every committed change to any captain_* row of this captain. */
    #[ORM\Column(type: Types::INTEGER, options: ['unsigned' => true, 'default' => 1])]
    private int $revision = 1;

    #[ORM\Column(type: Types::DATETIME_IMMUTABLE)]
    private \DateTimeImmutable $createdAt;

    #[ORM\Column(type: Types::DATETIME_IMMUTABLE)]
    private \DateTimeImmutable $updatedAt;

    private function __construct(User $user, \DateTimeImmutable $at)
    {
        $this->user = $user;
        $this->createdAt = $at;
        $this->updatedAt = $at;
    }
}
