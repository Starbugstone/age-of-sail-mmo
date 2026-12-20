<?php

declare(strict_types=1);

namespace App\Migrations;

use Doctrine\DBAL\Schema\Schema;
use Doctrine\Migrations\AbstractMigration;

final class Version20261220074200 extends AbstractMigration
{
    public function getDescription(): string
    {
        return 'Timed sea encounter, locked participants, event log, orders and individual settlements';
    }

    public function isTransactional(): bool
    {
        return false;
    }

    public function up(Schema $schema): void
    {
        $this->addSql('CREATE TABLE IF NOT EXISTS encounter (
            starts_ms BIGINT NOT NULL PRIMARY KEY, ends_ms BIGINT NOT NULL,
            resolved_ms BIGINT DEFAULT NULL, state JSON NOT NULL,
            INDEX idx_encounter_due (resolved_ms, ends_ms)
        ) ENGINE=InnoDB');
        $this->addSql('CREATE TABLE IF NOT EXISTS encounter_participant (
            starts_ms BIGINT NOT NULL, actor_id INT UNSIGNED NOT NULL, attempt INT UNSIGNED NOT NULL,
            INDEX idx_encounter_attempt (starts_ms, attempt, actor_id),
            state JSON NOT NULL, PRIMARY KEY (starts_ms, actor_id), INDEX idx_encounter_actor (actor_id),
            FOREIGN KEY (starts_ms) REFERENCES encounter (starts_ms) ON DELETE CASCADE,
            FOREIGN KEY (actor_id) REFERENCES movement_actor (id) ON DELETE CASCADE
        ) ENGINE=InnoDB');
        $this->addSql('CREATE TABLE IF NOT EXISTS encounter_event (
            starts_ms BIGINT NOT NULL, seq INT UNSIGNED NOT NULL, at_ms BIGINT NOT NULL, event JSON NOT NULL,
            PRIMARY KEY (starts_ms, seq),
            FOREIGN KEY (starts_ms) REFERENCES encounter (starts_ms) ON DELETE CASCADE
        ) ENGINE=InnoDB');
        $this->addSql('CREATE TABLE IF NOT EXISTS encounter_action_receipt (
            starts_ms BIGINT NOT NULL, actor_id INT UNSIGNED NOT NULL,
            id BIGINT UNSIGNED AUTO_INCREMENT NOT NULL PRIMARY KEY,
            command_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
            request_hash BINARY(32) NOT NULL, response JSON NOT NULL,
            UNIQUE INDEX uniq_encounter_order (starts_ms, actor_id, command_id),
            FOREIGN KEY (starts_ms, actor_id) REFERENCES encounter_participant (starts_ms, actor_id) ON DELETE CASCADE
        ) ENGINE=InnoDB');
        $this->addSql('CREATE TABLE IF NOT EXISTS encounter_settlement (
            starts_ms BIGINT NOT NULL, actor_id INT UNSIGNED NOT NULL, status VARCHAR(16) NOT NULL,
            id BIGINT UNSIGNED AUTO_INCREMENT NOT NULL PRIMARY KEY,
            share_minor INT UNSIGNED NOT NULL, paid_ms BIGINT DEFAULT NULL,
            UNIQUE INDEX uniq_encounter_settlement (starts_ms, actor_id), INDEX idx_encounter_unpaid (paid_ms, starts_ms),
            FOREIGN KEY (starts_ms, actor_id) REFERENCES encounter_participant (starts_ms, actor_id) ON DELETE CASCADE
        ) ENGINE=InnoDB');
        $this->addSql('ALTER TABLE movement_actor ADD COLUMN IF NOT EXISTS encounter_ms BIGINT DEFAULT NULL, ALGORITHM=INSTANT');
    }

    public function down(Schema $schema): void
    {
        $this->addSql('ALTER TABLE movement_actor DROP COLUMN IF EXISTS encounter_ms');
        foreach (['encounter_settlement', 'encounter_action_receipt', 'encounter_event', 'encounter_participant', 'encounter'] as $table) {
            $this->addSql('DROP TABLE IF EXISTS '.$table);
        }
    }
}
