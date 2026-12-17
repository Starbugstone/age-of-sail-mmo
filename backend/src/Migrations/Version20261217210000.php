<?php

declare(strict_types=1);

namespace App\Migrations;

use Doctrine\DBAL\Schema\Schema;
use Doctrine\Migrations\AbstractMigration;

final class Version20261217210000 extends AbstractMigration
{
    public function isTransactional(): bool
    {
        return false;
    }

    public function up(Schema $schema): void
    {
        $this->addSql('CREATE TABLE pirate_toll (
            captain_id INT UNSIGNED NOT NULL, npc_id INT UNSIGNED NOT NULL,
            issued_ms BIGINT NOT NULL, deadline_ms BIGINT NOT NULL,
            amount_minor BIGINT UNSIGNED NOT NULL, status VARCHAR(16) NOT NULL,
            until_ms BIGINT NOT NULL, PRIMARY KEY (captain_id, npc_id),
            FOREIGN KEY (captain_id) REFERENCES captain(id) ON DELETE CASCADE
        ) ENGINE=InnoDB');
    }

    public function down(Schema $schema): void
    {
        $this->addSql('DROP TABLE pirate_toll');
    }
}
