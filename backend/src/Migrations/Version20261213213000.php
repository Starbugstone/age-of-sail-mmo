<?php

declare(strict_types=1);

namespace App\Migrations;

use Doctrine\DBAL\Schema\Schema;
use Doctrine\Migrations\AbstractMigration;

/**
 * Offline voyages and away visibility (docs/movement-sync.md#offline-voyages). Additive only: it
 * creates movement_voyage, one row per captain's movement actor (keyed on movement_actor.id, the
 * surrogate id of Version20261213200000, which must run first), and leaves movement_actor
 * untouched, so the previous release runs unchanged beside it and ignores the new table. Deleting
 * an actor row (an account deleted) deletes its voyage. Guest rows never get one.
 *
 * Rollback: down() drops movement_voyage; run it before rolling back Version20261213200000. Voyages in progress are lost: each ship stays at the
 * pose of its last stored movement plan (where its captain last synced), away ships leave the
 * rosters and nobody's account, cargo or ledger changes.
 */
final class Version20261213213000 extends AbstractMigration
{
    public function getDescription(): string
    {
        return 'Offline voyages and away visibility for registered captains';
    }

    public function up(Schema $schema): void
    {
        $this->addSql('CREATE TABLE movement_voyage (scene_id VARCHAR(64) NOT NULL, rev INT UNSIGNED NOT NULL, status VARCHAR(16) NOT NULL, waypoints JSON NOT NULL, sails VARCHAR(8) NOT NULL, hull_id VARCHAR(64) NOT NULL, load_permille SMALLINT UNSIGNED NOT NULL, t0_ms BIGINT NOT NULL, start_pose JSON DEFAULT NULL, checkpoint JSON DEFAULT NULL, arrived_at_ms BIGINT DEFAULT NULL, plan_epoch INT UNSIGNED NOT NULL, rev_base INT UNSIGNED NOT NULL, rev_step INT UNSIGNED NOT NULL, away_sailed_m DOUBLE PRECISION NOT NULL, command_id VARCHAR(64) DEFAULT \'\' NOT NULL, command_hash VARCHAR(64) DEFAULT \'\' NOT NULL, command_answer JSON DEFAULT NULL, visible_until_ms BIGINT NOT NULL, min_x INT NOT NULL, max_x INT NOT NULL, min_z INT NOT NULL, max_z INT NOT NULL, updated_at_ms BIGINT NOT NULL, actor_id INT UNSIGNED NOT NULL, INDEX idx_voyage_scene_visible (scene_id, visible_until_ms, min_x, max_x, min_z, max_z), PRIMARY KEY (actor_id)) DEFAULT CHARACTER SET utf8mb4');
        $this->addSql('ALTER TABLE movement_voyage ADD CONSTRAINT FK_52BDD76910DAF24A FOREIGN KEY (actor_id) REFERENCES movement_actor (id) ON DELETE CASCADE');
    }

    public function down(Schema $schema): void
    {
        $this->addSql('ALTER TABLE movement_voyage DROP FOREIGN KEY FK_52BDD76910DAF24A');
        $this->addSql('DROP TABLE movement_voyage');
    }
}
