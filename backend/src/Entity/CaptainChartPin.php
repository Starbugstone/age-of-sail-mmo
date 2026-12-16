<?php

declare(strict_types=1);

namespace App\Entity;

use Doctrine\DBAL\Types\Types;
use Doctrine\ORM\Mapping as ORM;

/**
 * One pin a captain put on their world chart (docs/chart-pins.md). Written and read with DBAL
 * (App\Chart\ChartPins); the entity exists so migrations and schema validation know the table.
 */
#[ORM\Entity]
#[ORM\Table(name: 'captain_chart_pin')]
#[ORM\UniqueConstraint(name: 'uniq_chart_pin_key', columns: ['captain_id', 'pin_key'])]
class CaptainChartPin
{
    #[ORM\Id]
    #[ORM\GeneratedValue]
    #[ORM\Column(type: Types::BIGINT, options: ['unsigned' => true])]
    private ?int $id = null;

    #[ORM\ManyToOne]
    #[ORM\JoinColumn(name: 'captain_id', nullable: false, onDelete: 'CASCADE')]
    private Captain $captain;

    /** The id the game chose for the pin: 32 hexadecimal characters, so a repeated request is the same pin. */
    #[ORM\Column(length: 32)]
    private string $pinKey = '';

    /** World metres, +x east. */
    #[ORM\Column(type: Types::INTEGER)]
    private int $x = 0;

    /** World metres, +z north. */
    #[ORM\Column(type: Types::INTEGER)]
    private int $z = 0;

    /** A glyph id from shared/data/world/chart-pins.json. */
    #[ORM\Column(length: 16)]
    private string $glyph = '';

    /** The good the pin shows instead of its glyph; null for a plain mark. */
    #[ORM\Column(length: 32, nullable: true)]
    private ?string $commodityId = null;

    /** The town the pin belongs to; null for a pin on open chart. */
    #[ORM\Column(length: 32, nullable: true)]
    private ?string $settlementId = null;

    #[ORM\Column(length: 80)]
    private string $note = '';

    #[ORM\Column(type: Types::DATETIME_IMMUTABLE)]
    private \DateTimeImmutable $createdAt;

    #[ORM\Column(type: Types::DATETIME_IMMUTABLE)]
    private \DateTimeImmutable $updatedAt;

    private function __construct(Captain $captain, \DateTimeImmutable $at)
    {
        $this->captain = $captain;
        $this->createdAt = $at;
        $this->updatedAt = $at;
    }
}
