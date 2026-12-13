<?php

declare(strict_types=1);

namespace App\Migrations;

use Doctrine\DBAL\Schema\Schema;
use Doctrine\Migrations\AbstractMigration;

/**
 * Provider forecast cache (docs/weather-service.md#forecast-cache): the last MET Norway answer
 * per coordinate with its Expires and Last-Modified headers. Additive: the previous release
 * ignores the table.
 *
 * Rollback: down() drops the table. The next refresh then asks MET Norway again for every
 * region it refreshes (at most 115 requests, spread by the refresh budget); published weather
 * history is not touched.
 */
final class Version20261213180000 extends AbstractMigration
{
    public function getDescription(): string
    {
        return 'Weather provider forecast cache';
    }

    public function up(Schema $schema): void
    {
        $this->addSql('CREATE TABLE weather_forecast_cache (provider VARCHAR(32) NOT NULL, coord_key VARCHAR(40) NOT NULL, body MEDIUMTEXT NOT NULL, expires_at_ms BIGINT DEFAULT NULL, last_modified VARCHAR(64) DEFAULT NULL, fetched_at_ms BIGINT NOT NULL, PRIMARY KEY (provider, coord_key)) DEFAULT CHARACTER SET utf8mb4');
    }

    public function down(Schema $schema): void
    {
        $this->addSql('DROP TABLE weather_forecast_cache');
    }
}
