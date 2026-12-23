<?php

declare(strict_types=1);

namespace App\Migrations;

use Doctrine\DBAL\Schema\Schema;
use Doctrine\Migrations\AbstractMigration;

final class Version20261223150000 extends AbstractMigration
{
    public function getDescription(): string
    {
        return 'Keep each captain\'s stories: offers, promises, choices, finds and the ship\'s ornaments';
    }

    public function isTransactional(): bool
    {
        return false;
    }

    public function up(Schema $schema): void
    {
        $this->addSql('CREATE TABLE captain_story (
            captain_id INT UNSIGNED NOT NULL, version INT UNSIGNED NOT NULL, seed INT UNSIGNED NOT NULL,
            progress JSON NOT NULL, done JSON NOT NULL, finds JSON NOT NULL, dress VARCHAR(24) NOT NULL,
            PRIMARY KEY(captain_id),
            FOREIGN KEY(captain_id) REFERENCES captain(id) ON DELETE CASCADE
        ) ENGINE=InnoDB');
    }

    /**
     * Drops choices, finds and ornaments; the silver, cargo and standing they moved stay, with
     * their receipts. The previous release does not read the table, but its ledger audit does not
     * know `story` receipts: roll the code back first and expect it to name them.
     */
    public function down(Schema $schema): void
    {
        $this->addSql('DROP TABLE captain_story');
    }
}
