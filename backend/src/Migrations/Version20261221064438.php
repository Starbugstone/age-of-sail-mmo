<?php

declare(strict_types=1);

namespace App\Migrations;

use Doctrine\DBAL\Schema\Schema;
use Doctrine\Migrations\AbstractMigration;

final class Version20261221064438 extends AbstractMigration
{
    public function getDescription(): string
    {
        return 'Remember battle damage and the repair quote revision on each owned hull';
    }

    public function isTransactional(): bool
    {
        return false;
    }

    public function up(Schema $schema): void
    {
        $this->addSql('ALTER TABLE captain_ship_item
            ADD COLUMN IF NOT EXISTS hull_damage SMALLINT UNSIGNED DEFAULT 0 NOT NULL,
            ADD COLUMN IF NOT EXISTS condition_revision INT UNSIGNED DEFAULT 0 NOT NULL,
            ALGORITHM=INSTANT');
    }

    public function down(Schema $schema): void
    {
        $this->addSql("UPDATE duel SET state = JSON_REMOVE(state, '$.npc.startHull')
            WHERE defender_id IS NULL AND JSON_CONTAINS_PATH(state, 'one', '$.npc.startHull')");
        $this->addSql('ALTER TABLE captain_ship_item DROP COLUMN IF EXISTS hull_damage, DROP COLUMN IF EXISTS condition_revision');
    }
}
