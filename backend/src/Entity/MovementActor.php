<?php

declare(strict_types=1);

namespace App\Entity;

use Doctrine\DBAL\Types\Types;
use Doctrine\ORM\Mapping as ORM;

/**
 * Server-approved movement state of a captain, one row per account. Written and read with DBAL
 * (App\Movement\MovementStore); the entity exists so migrations and schema validation know the
 * table. See docs/movement-sync.md#storage-locks-and-failure-cases. Times are UTC milliseconds.
 */
#[ORM\Entity]
#[ORM\Table(name: 'movement_actor')]
#[ORM\Index(name: 'idx_movement_scene_lease', columns: ['scene_id', 'lease_until_ms'])]
class MovementActor
{
    #[ORM\Id]
    #[ORM\OneToOne]
    #[ORM\JoinColumn(name: 'user_id', nullable: false, onDelete: 'CASCADE')]
    private User $user;

    #[ORM\Column(length: 64)]
    private string $sceneId = '';

    #[ORM\Column(length: 64)]
    private string $hullId = '';

    /** Tab identity of the join that started the current epoch; '' for clients that send none. */
    #[ORM\Column(length: 64, options: ['default' => ''])]
    private string $joinId = '';

    #[ORM\Column(type: Types::SMALLINT, options: ['unsigned' => true])]
    private int $loadPermille = 0;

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

    private function __construct(User $user)
    {
        $this->user = $user;
    }
}
