<?php

declare(strict_types=1);

namespace App\Entity;

use Doctrine\DBAL\Types\Types;
use Doctrine\ORM\Mapping as ORM;

/**
 * Last reported position of a logged-in player, one row per account. Written and read with
 * DBAL (App\Presence\PresenceStore); the entity exists so migrations and schema validation
 * know the table.
 *
 * The position is reported by the client. It is observation data for the admin world view
 * only: no gameplay rule reads it. Server-approved movement plans (docs/presence.md) replace it.
 * Times are UTC milliseconds since the Unix epoch.
 */
#[ORM\Entity]
#[ORM\Table(name: 'player_presence')]
#[ORM\Index(name: 'idx_presence_lease', columns: ['lease_until_ms'])]
class PlayerPresence
{
    #[ORM\Id]
    #[ORM\OneToOne]
    #[ORM\JoinColumn(name: 'user_id', nullable: false, onDelete: 'CASCADE')]
    private User $user;

    #[ORM\Column(length: 64)]
    private string $sceneId = '';

    #[ORM\Column(type: Types::FLOAT)]
    private float $x = 0.0;

    #[ORM\Column(type: Types::FLOAT)]
    private float $z = 0.0;

    #[ORM\Column(type: Types::FLOAT)]
    private float $headingDeg = 0.0;

    #[ORM\Column(type: Types::FLOAT, nullable: true)]
    private ?float $speedKn = null;

    #[ORM\Column(type: Types::BIGINT)]
    private int $reportedAtMs = 0;

    #[ORM\Column(type: Types::BIGINT)]
    private int $leaseUntilMs = 0;

    #[ORM\Column(type: Types::INTEGER, options: ['unsigned' => true])]
    private int $revision = 0;

    /** Reports rejected as implausible jumps during the current lease. */
    #[ORM\Column(type: Types::INTEGER, options: ['unsigned' => true, 'default' => 0])]
    private int $rejectedReports = 0;

    private function __construct(User $user)
    {
        $this->user = $user;
    }
}
