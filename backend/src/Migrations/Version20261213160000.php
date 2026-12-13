<?php

declare(strict_types=1);

namespace App\Migrations;

use Doctrine\DBAL\Schema\Schema;
use Doctrine\Migrations\AbstractMigration;

/**
 * Movement state for server-approved sailing plans (docs/movement-sync.md). Additive: the
 * previous release ignores the new table.
 *
 * Rollback: down() drops movement_actor, so captains lose their last positions and respawn at
 * the chart spawn. Accounts are not touched.
 */
final class Version20261213160000 extends AbstractMigration
{
    public function getDescription(): string
    {
        return 'Movement actors for server-approved sailing plans';
    }

    public function up(Schema $schema): void
    {
        $this->addSql('CREATE TABLE movement_actor (scene_id VARCHAR(64) NOT NULL, hull_id VARCHAR(64) NOT NULL, join_id VARCHAR(64) DEFAULT \'\' NOT NULL, load_permille SMALLINT UNSIGNED NOT NULL, epoch INT UNSIGNED NOT NULL, revision INT UNSIGNED NOT NULL, intent_seq INT UNSIGNED NOT NULL, intent JSON NOT NULL, plan JSON NOT NULL, plan_end_ms BIGINT NOT NULL, lease_until_ms BIGINT NOT NULL, lease_renewed_ms BIGINT NOT NULL, updated_at_ms BIGINT NOT NULL, user_id INT UNSIGNED NOT NULL, INDEX idx_movement_scene_lease (scene_id, lease_until_ms), PRIMARY KEY (user_id)) DEFAULT CHARACTER SET utf8mb4');
        $this->addSql('ALTER TABLE movement_actor ADD CONSTRAINT FK_B9CF81ECA76ED395 FOREIGN KEY (user_id) REFERENCES user_account (id) ON DELETE CASCADE');
    }

    public function down(Schema $schema): void
    {
        $this->addSql('ALTER TABLE movement_actor DROP FOREIGN KEY FK_B9CF81ECA76ED395');
        $this->addSql('DROP TABLE movement_actor');
    }
}
