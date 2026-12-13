<?php

declare(strict_types=1);

namespace App\Weather\Entity;

use Doctrine\DBAL\Types\Types;
use Doctrine\ORM\Mapping as ORM;

/**
 * The last provider answer for one coordinate (App\Weather\DbalForecastCache). Written and read
 * with DBAL; the entity exists so migrations and schema validation know the table. Times are
 * UTC milliseconds.
 */
#[ORM\Entity]
#[ORM\Table(name: 'weather_forecast_cache')]
class WeatherForecastCacheRecord
{
    #[ORM\Id]
    #[ORM\Column(length: 32)]
    public string $provider = '';

    #[ORM\Id]
    #[ORM\Column(length: 40)]
    public string $coordKey = '';

    /** Decoded response body; a MET Norway compact forecast is about 30 to 60 kB. */
    #[ORM\Column(type: Types::TEXT, length: 16777215)]
    public string $body = '';

    #[ORM\Column(type: Types::BIGINT, nullable: true)]
    public ?int $expiresAtMs = null;

    /** Last-Modified exactly as received, sent back as If-Modified-Since */
    #[ORM\Column(length: 64, nullable: true)]
    public ?string $lastModified = null;

    #[ORM\Column(type: Types::BIGINT)]
    public int $fetchedAtMs = 0;
}
