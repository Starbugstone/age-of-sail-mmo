<?php

declare(strict_types=1);

namespace App\Weather\Entity;

use Doctrine\DBAL\Types\Types;
use Doctrine\ORM\Mapping as ORM;

/**
 * One weather refresh: the revision every region's snapshot of that refresh carries. Written
 * and read with DBAL (App\Weather\WeatherStore); the entity exists so migrations and schema
 * validation know the table. Times are UTC milliseconds.
 */
#[ORM\Entity(readOnly: true)]
#[ORM\Table(name: 'weather_refresh')]
#[ORM\Index(name: 'idx_weather_refresh_started', columns: ['started_at_ms'])]
class WeatherRefreshRecord
{
    #[ORM\Id]
    #[ORM\Column(type: Types::INTEGER, options: ['unsigned' => true])]
    public int $revision = 0;

    #[ORM\Column(type: Types::BIGINT)]
    public int $startedAtMs = 0;

    #[ORM\Column(type: Types::BIGINT)]
    public int $effectiveAtMs = 0;

    #[ORM\Column(type: Types::BIGINT)]
    public int $nextRefreshDueMs = 0;

    #[ORM\Column(length: 32)]
    public string $provider = '';

    #[ORM\Column(type: Types::SMALLINT, options: ['unsigned' => true])]
    public int $regionsFresh = 0;

    #[ORM\Column(type: Types::SMALLINT, options: ['unsigned' => true])]
    public int $regionsStale = 0;

    #[ORM\Column(type: Types::SMALLINT, options: ['unsigned' => true])]
    public int $regionsFallback = 0;

    #[ORM\Column(length: 255, nullable: true)]
    public ?string $error = null;
}
