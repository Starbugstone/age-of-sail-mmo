<?php

declare(strict_types=1);

namespace App\Migrations;

use Doctrine\DBAL\Schema\Schema;
use Doctrine\Migrations\AbstractMigration;

final class Version20261219090000 extends AbstractMigration
{
    public function isTransactional(): bool
    {
        return false;
    }

    public function up(Schema $schema): void
    {
        $this->addSql('CREATE TABLE npc_passage (
            block_id SMALLINT UNSIGNED NOT NULL, effective_ms BIGINT NOT NULL,
            fleet MEDIUMBLOB NOT NULL, carriers BLOB NOT NULL, clocks MEDIUMBLOB NOT NULL,
            PRIMARY KEY(block_id, effective_ms), INDEX idx_passage_time(effective_ms)
        ) ENGINE=InnoDB');
    }

    public function down(Schema $schema): void
    {
        $this->addSql('DROP TABLE npc_passage');
    }
}
