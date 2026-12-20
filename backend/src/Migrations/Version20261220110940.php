<?php

declare(strict_types=1);

namespace App\Migrations;

use Doctrine\DBAL\Schema\Schema;
use Doctrine\Migrations\AbstractMigration;

final class Version20261220110940 extends AbstractMigration
{
    public function getDescription(): string
    {
        return 'Opt-in practice duels, bounded command replay and movement lookup';
    }

    public function isTransactional(): bool
    {
        return false;
    }

    public function up(Schema $schema): void
    {
        $this->addSql('CREATE TABLE IF NOT EXISTS duel (
            id INT UNSIGNED AUTO_INCREMENT NOT NULL PRIMARY KEY,
            challenger_id INT UNSIGNED NOT NULL, defender_id INT UNSIGNED NOT NULL,
            expires_ms BIGINT NOT NULL, resolved_ms BIGINT DEFAULT NULL,
            state JSON NOT NULL, INDEX idx_duel_expires (expires_ms),
            INDEX idx_duel_challenger (challenger_id), INDEX idx_duel_defender (defender_id),
            FOREIGN KEY (challenger_id) REFERENCES movement_actor (id) ON DELETE CASCADE,
            FOREIGN KEY (defender_id) REFERENCES movement_actor (id) ON DELETE CASCADE
        ) ENGINE=InnoDB');
        $this->addSql('CREATE TABLE IF NOT EXISTS duel_action_receipt (
            id BIGINT UNSIGNED AUTO_INCREMENT NOT NULL PRIMARY KEY,
            actor_id INT UNSIGNED NOT NULL, duel_id INT UNSIGNED NOT NULL,
            command_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
            request_hash BINARY(32) NOT NULL, response JSON NOT NULL,
            UNIQUE INDEX uniq_duel_order (actor_id, command_id), INDEX idx_duel_receipt (duel_id),
            FOREIGN KEY (duel_id) REFERENCES duel (id) ON DELETE CASCADE
        ) ENGINE=InnoDB');
        $this->addSql('ALTER TABLE movement_actor ADD COLUMN IF NOT EXISTS duel_id INT UNSIGNED DEFAULT NULL, ALGORITHM=INSTANT');
    }

    public function down(Schema $schema): void
    {
        $this->addSql('ALTER TABLE movement_actor DROP COLUMN IF EXISTS duel_id');
        $this->addSql('DROP TABLE IF EXISTS duel_action_receipt');
        $this->addSql('DROP TABLE IF EXISTS duel');
    }
}
