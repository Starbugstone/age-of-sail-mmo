<?php

declare(strict_types=1);

namespace App\Migrations;

use Doctrine\DBAL\Schema\Schema;
use Doctrine\Migrations\AbstractMigration;

/**
 * Chart pins per captain (docs/chart-pins.md). Additive: an older release ignores the new table.
 * down() drops every captain's pins and nothing else.
 */
final class Version20261216100000 extends AbstractMigration
{
    public function getDescription(): string
    {
        return 'Add the pins a captain puts on their world chart';
    }

    public function up(Schema $schema): void
    {
        $this->addSql('CREATE TABLE captain_chart_pin (id BIGINT UNSIGNED AUTO_INCREMENT NOT NULL, pin_key VARCHAR(32) NOT NULL, x INT NOT NULL, z INT NOT NULL, glyph VARCHAR(16) NOT NULL, commodity_id VARCHAR(32) DEFAULT NULL, settlement_id VARCHAR(32) DEFAULT NULL, note VARCHAR(80) NOT NULL, created_at DATETIME NOT NULL, updated_at DATETIME NOT NULL, captain_id INT UNSIGNED NOT NULL, INDEX IDX_7F3672843346729B (captain_id), UNIQUE INDEX uniq_chart_pin_key (captain_id, pin_key), PRIMARY KEY (id)) DEFAULT CHARACTER SET utf8mb4');
        $this->addSql('ALTER TABLE captain_chart_pin ADD CONSTRAINT FK_7F3672843346729B FOREIGN KEY (captain_id) REFERENCES captain (id) ON DELETE CASCADE');
    }

    public function down(Schema $schema): void
    {
        $this->addSql('ALTER TABLE captain_chart_pin DROP FOREIGN KEY FK_7F3672843346729B');
        $this->addSql('DROP TABLE captain_chart_pin');
    }
}
