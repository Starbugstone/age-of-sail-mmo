<?php

declare(strict_types=1);

namespace App\Entity;

use Doctrine\DBAL\Types\Types;
use Doctrine\ORM\Mapping as ORM;

/**
 * A registered captain's voyage and away visibility, one row per captain's movement actor. Written and read with
 * DBAL (App\Movement\VoyageStore); the entity exists so migrations and schema validation know the
 * table. See docs/movement-sync.md#offline-voyages. Times are UTC milliseconds, positions world
 * metres.
 */
#[ORM\Entity]
#[ORM\Table(name: 'movement_voyage')]
#[ORM\Index(name: 'idx_voyage_scene_visible', columns: ['scene_id', 'visible_until_ms', 'min_x', 'max_x', 'min_z', 'max_z'])]
class MovementVoyage
{
    /** The captain's movement row (never a guest's); deleting it deletes the voyage. */
    #[ORM\Id]
    #[ORM\OneToOne]
    #[ORM\JoinColumn(name: 'actor_id', referencedColumnName: 'id', nullable: false, onDelete: 'CASCADE')]
    private MovementActor $actor;

    #[ORM\Column(length: 64)]
    private string $sceneId = '';

    /** Voyage revision: +1 for every new route or cancel. */
    #[ORM\Column(type: Types::INTEGER, options: ['unsigned' => true])]
    private int $rev = 0;

    /** idle, sailing, arrived, stopped or cancelled. */
    #[ORM\Column(length: 16)]
    private string $status = 'idle';

    /** @var list<array{x: float, z: float}> */
    #[ORM\Column(type: Types::JSON)]
    private array $waypoints = [];

    #[ORM\Column(length: 8)]
    private string $sails = 'full';

    #[ORM\Column(length: 64)]
    private string $hullId = '';

    #[ORM\Column(type: Types::SMALLINT, options: ['unsigned' => true])]
    private int $loadPermille = 0;

    #[ORM\Column(type: Types::SMALLINT, options: ['unsigned' => true, 'default' => 0])]
    private int $refits = 0;

    #[ORM\Column(type: Types::BIGINT)]
    private int $t0Ms = 0;

    /** @var array<string, float>|null */
    #[ORM\Column(type: Types::JSON, nullable: true)]
    private ?array $startPose = null;

    /** @var array<string, mixed>|null */
    #[ORM\Column(type: Types::JSON, nullable: true)]
    private ?array $checkpoint = null;

    #[ORM\Column(type: Types::BIGINT, nullable: true)]
    private ?int $arrivedAtMs = null;

    /** Epoch and revision numbering of the plans derived from the voyage. */
    #[ORM\Column(type: Types::INTEGER, options: ['unsigned' => true])]
    private int $planEpoch = 0;

    #[ORM\Column(type: Types::INTEGER, options: ['unsigned' => true])]
    private int $revBase = 0;

    #[ORM\Column(type: Types::INTEGER, options: ['unsigned' => true])]
    private int $revStep = 0;

    /** World metres sailed during the captain's last absence. */
    #[ORM\Column(type: Types::FLOAT)]
    private float $awaySailedM = 0.0;

    #[ORM\Column(length: 64, options: ['default' => ''])]
    private string $commandId = '';

    #[ORM\Column(length: 64, options: ['default' => ''])]
    private string $commandHash = '';

    /** @var array<string, mixed>|null */
    #[ORM\Column(type: Types::JSON, nullable: true)]
    private ?array $commandAnswer = null;

    #[ORM\Column(type: Types::BIGINT)]
    private int $visibleUntilMs = 0;

    /** Box around everything the ship can still sail through, for the roster's index range. */
    #[ORM\Column(type: Types::INTEGER)]
    private int $minX = 0;

    #[ORM\Column(type: Types::INTEGER)]
    private int $maxX = 0;

    #[ORM\Column(type: Types::INTEGER)]
    private int $minZ = 0;

    #[ORM\Column(type: Types::INTEGER)]
    private int $maxZ = 0;

    #[ORM\Column(type: Types::BIGINT)]
    private int $updatedAtMs = 0;

    #[ORM\Column(length: 32, nullable: true)]
    private ?string $offlineRefusal = null;

    #[ORM\Column(type: Types::BIGINT, nullable: true)]
    private ?int $lastChallengeMs = null;

    private function __construct(MovementActor $actor)
    {
        $this->actor = $actor;
    }
}
