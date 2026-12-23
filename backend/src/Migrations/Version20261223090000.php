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
            captain_id INT UNSIGNED NOT NULL, version INT UNSIGNED NOT NULL, receipt_cursor BIGINT UNSIGNED NOT NULL,
            counters JSON NOT NULL, hailed JSON NOT NULL, entries JSON NOT NULL,
            PRIMARY KEY(captain_id),
            FOREIGN KEY(captain_id) REFERENCES captain(id) ON DELETE CASCADE
        ) ENGINE=InnoDB');
    }

    /**
     * Additive, so the previous release runs on the new schema. Dropping the table loses sightings
     * and hails; a later up() writes ports, sales and catches again from the receipts.
     */
    public function down(Schema $schema): void
    {
        $this->addSql('DROP TABLE captain_log');
    }
}
