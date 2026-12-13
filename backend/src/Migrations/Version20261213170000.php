<?php

declare(strict_types=1);

namespace App\Migrations;

use Doctrine\DBAL\Schema\Schema;
use Doctrine\Migrations\AbstractMigration;

/**
 * Regional weather revisions (docs/weather-service.md#data-model). Additive: the previous
 * release ignores the new tables.
 *
 * Rollback: down() drops both tables. Every region then reads the fallback preset until the
 * next refresh publishes revision 1 again. No other table is touched.
 */
final class Version20261213170000 extends AbstractMigration
{
    public function getDescription(): string
    {
        return 'Weather refresh revisions and regional snapshots';
    }

    public function up(Schema $schema): void
    {
        $this->addSql('CREATE TABLE weather_refresh (revision INT UNSIGNED NOT NULL, started_at_ms BIGINT NOT NULL, effective_at_ms BIGINT NOT NULL, next_refresh_due_ms BIGINT NOT NULL, provider VARCHAR(32) NOT NULL, regions_fresh SMALLINT UNSIGNED NOT NULL, regions_stale SMALLINT UNSIGNED NOT NULL, regions_fallback SMALLINT UNSIGNED NOT NULL, error VARCHAR(255) DEFAULT NULL, INDEX idx_weather_refresh_started (started_at_ms), PRIMARY KEY (revision)) DEFAULT CHARACTER SET utf8mb4');
        $this->addSql('CREATE TABLE weather_snapshot (revision INT UNSIGNED NOT NULL, region_id VARCHAR(64) NOT NULL, effective_at_ms BIGINT NOT NULL, observed_at_ms BIGINT DEFAULT NULL, fetched_at_ms BIGINT DEFAULT NULL, wind_from_deg DOUBLE PRECISION DEFAULT NULL, wind_speed_ms DOUBLE PRECISION NOT NULL, gust_ms DOUBLE PRECISION DEFAULT NULL, sea_state VARCHAR(16) NOT NULL, cloud_cover DOUBLE PRECISION DEFAULT NULL, precipitation_mm DOUBLE PRECISION DEFAULT NULL, source VARCHAR(32) NOT NULL, stale TINYINT NOT NULL, INDEX idx_weather_snapshot_region_effective (region_id, effective_at_ms), PRIMARY KEY (revision, region_id)) DEFAULT CHARACTER SET utf8mb4');
    }

    public function down(Schema $schema): void
    {
        $this->addSql('DROP TABLE weather_snapshot');
        $this->addSql('DROP TABLE weather_refresh');
    }
}
