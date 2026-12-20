<?php

declare(strict_types=1);

namespace App\Entity;

use Doctrine\DBAL\Types\Types;
use Doctrine\ORM\Mapping as ORM;

/**
 * Server-approved movement state of one ship: a captain (one row per captain) or a guest (one
 * row per guest session, never saved beyond it). Written and read with DBAL
 * (App\Movement\MovementStore); the entity exists so migrations and schema validation know the
 * table. See docs/movement-sync.md#storage-locks-and-failure-cases. Times are UTC milliseconds.
 * Exactly one of user and guestKey is set (CHECK constraint in the migration).
 */
#[ORM\Entity]
#[ORM\Table(name: 'movement_actor')]
#[ORM\Index(name: 'idx_movement_scene_lease', columns: ['scene_id', 'lease_until_ms'])]
#[ORM\Index(name: 'idx_movement_user', columns: ['user_id'])]
#[ORM\UniqueConstraint(name: 'uniq_movement_captain', columns: ['captain_id'])]
#[ORM\UniqueConstraint(name: 'uniq_movement_guest', columns: ['guest_key'])]
class MovementActor
{
    /** The actorId other players see in rosters and plans. Not the account id. */
    #[ORM\Id]
    #[ORM\GeneratedValue]
    #[ORM\Column(type: Types::INTEGER, options: ['unsigned' => true])]
    private ?int $id = null;

    #[ORM\Column(type: Types::INTEGER, nullable: true, options: ['unsigned' => true])]
    private ?int $hailTarget = null;

    #[ORM\Column(type: Types::BIGINT, nullable: true)]
    private ?int $hailUntilMs = null;

    #[ORM\Column(type: Types::BIGINT, nullable: true)]
    private ?int $encounterMs = null;

    /** A short-lived duel or its latest result. A missing, pruned record is idle. */
    #[ORM\Column(nullable: true, options: ['unsigned' => true])]
    private ?int $duelId = null;

    #[ORM\ManyToOne]
    #[ORM\JoinColumn(name: 'user_id', nullable: true, onDelete: 'CASCADE')]
    private ?User $user;

    /** The captain this ship belongs to; null for guests (docs/captains.md#storage). */
    #[ORM\OneToOne]
    #[ORM\JoinColumn(name: 'captain_id', nullable: true, onDelete: 'CASCADE')]
    private ?Captain $captain = null;

    /** Server-generated guest identity from the Symfony session (docs/movement-sync.md#guests). */
    #[ORM\Column(length: 32, nullable: true)]
    private ?string $guestKey = null;

    /** The name other players see for a guest, e.g. "Guest 4821". */
    #[ORM\Column(length: 24, nullable: true)]
    private ?string $guestLabel = null;

    /** Set when an administrator removed this guest ship; the guest session cannot rejoin. */
    #[ORM\Column(type: Types::BIGINT, nullable: true)]
    private ?int $removedAtMs = null;

    #[ORM\Column(length: 64)]
    private string $sceneId = '';

    #[ORM\Column(length: 64)]
    private string $hullId = '';

    /** Tab identity of the join that started the current epoch; '' for clients that send none. */
    #[ORM\Column(length: 64, options: ['default' => ''])]
    private string $joinId = '';

    #[ORM\Column(type: Types::SMALLINT, options: ['unsigned' => true])]
    private int $loadPermille = 0;

    #[ORM\Column(type: Types::SMALLINT, options: ['unsigned' => true, 'default' => 0])]
    private int $refits = 0;

    #[ORM\Column(type: Types::INTEGER, options: ['unsigned' => true])]
    private int $epoch = 0;

    #[ORM\Column(type: Types::INTEGER, options: ['unsigned' => true])]
    private int $revision = 0;

    #[ORM\Column(type: Types::INTEGER, options: ['unsigned' => true])]
    private int $intentSeq = 0;

    /** @var array<string, mixed> */
    #[ORM\Column(type: Types::JSON)]
    private array $intent = [];

    /**
     * Exactly the plan JSON clients receive.
     *
     * @var array<string, mixed>
     */
    #[ORM\Column(type: Types::JSON)]
    private array $plan = [];

    #[ORM\Column(type: Types::BIGINT)]
    private int $planEndMs = 0;

    #[ORM\Column(type: Types::BIGINT)]
    private int $leaseUntilMs = 0;

    #[ORM\Column(type: Types::BIGINT)]
    private int $leaseRenewedMs = 0;

    #[ORM\Column(type: Types::BIGINT)]
    private int $updatedAtMs = 0;

    #[ORM\Column(options: ['default' => false])]
    private bool $anchored = false;
    #[ORM\Column(type: Types::BIGINT, nullable: true)]
    private ?int $castMs = null;
    #[ORM\Column(length: 64, nullable: true)]
    private ?string $castGround = null;
    #[ORM\Column(type: Types::BIGINT, nullable: true)]
    private ?int $fishReadyMs = null;

    /** @var array<string,mixed>|null */
    #[ORM\Column(type: Types::JSON, nullable: true)]
    private ?array $townWalk = null;

    private function __construct(?User $user)
    {
        $this->user = $user;
    }
}
