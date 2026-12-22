<?php

declare(strict_types=1);

namespace App\Migrations;

use Doctrine\DBAL\Schema\Schema;
use Doctrine\Migrations\AbstractMigration;

final class Version20261223090000 extends AbstractMigration
{
    public function getDescription(): string
    {
        return 'Keep each captain\'s log: goals reached, discoveries and running totals';
    }

    public function isTransactional(): bool
    {
        return false;
    }

    public function up(Schema $schema): void
    {
        $this->addSql('CREATE TABLE captain_log (
            id INT UNSIGNED AUTO_INCREMENT NOT NULL, captain_id INT UNSIGNED NOT NULL, receipt_cursor BIGINT UNSIGNED NOT NULL,
            counters JSON NOT NULL, hailed JSON NOT NULL, updated_at_ms BIGINT NOT NULL,
            PRIMARY KEY(id), UNIQUE INDEX UNIQ_83050CE83346729B (captain_id),
            FOREIGN KEY(captain_id) REFERENCES captain(id) ON DELETE CASCADE
        ) ENGINE=InnoDB');
        $this->addSql('CREATE TABLE captain_log_entry (
            log_id INT UNSIGNED NOT NULL, kind VARCHAR(12) NOT NULL, entry_id VARCHAR(40) NOT NULL,
            at_ms BIGINT NOT NULL, near_port VARCHAR(32) DEFAULT NULL,
            PRIMARY KEY(log_id, kind, entry_id),
            FOREIGN KEY(log_id) REFERENCES captain_log(id) ON DELETE CASCADE
        ) ENGINE=InnoDB');
    }

    /**
     * Additive, so the previous release runs on the new schema. Dropping the tables loses sightings
     * and hails; a later up() writes ports, sales and catches again from the receipts.
     */
    public function down(Schema $schema): void
    {
        $this->addSql('DROP TABLE captain_log_entry');
        $this->addSql('DROP TABLE captain_log');
    }
}
