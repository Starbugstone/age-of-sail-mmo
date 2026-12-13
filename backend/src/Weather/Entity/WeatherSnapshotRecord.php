<?php

declare(strict_types=1);

namespace App\Weather\Entity;

use Doctrine\DBAL\Types\Types;
use Doctrine\ORM\Mapping as ORM;

/**
 * One region's weather in one refresh revision. Every refresh writes a row for every region,
 * so the newest row of a region with effective_at_ms <= t is the weather at t. Written and read
 * with DBAL (App\Weather\WeatherStore); the entity exists for migrations and schema validation.
 */
#[ORM\Entity(readOnly: true)]
#[ORM\Table(name: 'weather_snapshot')]
#[ORM\Index(name: 'idx_weather_snapshot_region_effective', columns: ['region_id', 'effective_at_ms'])]
class WeatherSnapshotRecord
{
    #[ORM\Id]
    #[ORM\Column(type: Types::INTEGER, options: ['unsigned' => true])]
    public int $revision = 0;

    #[ORM\Id]
    #[ORM\Column(length: 64)]
    public string $regionId = '';

    #[ORM\Column(type: Types::BIGINT)]
    public int $effectiveAtMs = 0;

    /** Provider observation time; null for the fallback preset */
    #[ORM\Column(type: Types::BIGINT, nullable: true)]
    public ?int $observedAtMs = null;

    /** When the provider returned this observation; null for the fallback preset */
    #[ORM\Column(type: Types::BIGINT, nullable: true)]
    public ?int $fetchedAtMs = null;

    /** Bearing the wind blows from, [0, 360); null for a calm without a bearing */
    #[ORM\Column(type: Types::FLOAT, nullable: true)]
    public ?float $windFromDeg = null;

    /** Sustained speed, capped at the gameplay limit */
    #[ORM\Column(type: Types::FLOAT)]
    public float $windSpeedMs = 0.0;

    #[ORM\Column(type: Types::FLOAT, nullable: true)]
    public ?float $gustMs = null;

    #[ORM\Column(length: 16)]
    public string $seaState = '';

    /** 0 to 1 */
    #[ORM\Column(type: Types::FLOAT, nullable: true)]
    public ?float $cloudCover = null;

    #[ORM\Column(type: Types::FLOAT, nullable: true)]
    public ?float $precipitationMm = null;

    /** Provider name, or "fallback" */
    #[ORM\Column(length: 32)]
    public string $source = '';

    /** True when this row repeats an older observation or the fallback preset */
    #[ORM\Column]
    public bool $stale = false;
}
