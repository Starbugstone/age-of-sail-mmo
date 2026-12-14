<?php

declare(strict_types=1);

namespace App\Migrations;

use Doctrine\DBAL\Schema\Schema;
use Doctrine\Migrations\AbstractMigration;

/**
 * Guests on the shared sea (docs/movement-sync.md#guests). movement_actor gets a surrogate
 * primary key `id`, so a row belongs either to an account (`user_id`, now nullable and unique)
 * or to a guest session (`guest_key`, unique), never both (CHECK). Existing rows keep
 * id = user_id, so the actorId in plans already sent does not change. `guest_label` is the
 * name other players see; `removed_at_ms` marks a guest ship an administrator removed.
 *
 * Additive for the previous release: it never reads the new columns and writes captain rows by
 * user_id, which stays unique. That release cannot see guest rows' owner, so deploy the
 * previous code only after down().
 *
 * Rollback: down() deletes guest rows (guests keep nothing by design), then restores user_id as
 * the primary key with its foreign key. Captain rows and their last positions are kept. Their
 * stored plans may carry an actorId that is not the user id until the captain's next join.
 */
final class Version20261213200000 extends AbstractMigration
{
    public function getDescription(): string
    {
        return 'Guest actors on the shared sea: surrogate movement actor id, guest key and label';
    }

    public function up(Schema $schema): void
    {
        $this->addSql('ALTER TABLE movement_actor DROP FOREIGN KEY FK_B9CF81ECA76ED395');
        $this->addSql('ALTER TABLE movement_actor DROP PRIMARY KEY, ADD id INT UNSIGNED DEFAULT 0 NOT NULL FIRST');
        $this->addSql('UPDATE movement_actor SET id = user_id');
        $this->addSql('ALTER TABLE movement_actor MODIFY id INT UNSIGNED AUTO_INCREMENT NOT NULL, ADD PRIMARY KEY (id), MODIFY user_id INT UNSIGNED DEFAULT NULL, ADD guest_key VARCHAR(32) DEFAULT NULL, ADD guest_label VARCHAR(24) DEFAULT NULL, ADD removed_at_ms BIGINT DEFAULT NULL, ADD UNIQUE INDEX uniq_movement_user (user_id), ADD UNIQUE INDEX uniq_movement_guest (guest_key)');
        $this->addSql('ALTER TABLE movement_actor ADD CONSTRAINT chk_movement_actor_owner CHECK ((user_id IS NULL) <> (guest_key IS NULL))');
        $this->addSql('ALTER TABLE movement_actor ADD CONSTRAINT FK_B9CF81ECA76ED395 FOREIGN KEY (user_id) REFERENCES user_account (id) ON DELETE CASCADE');
    }

    public function down(Schema $schema): void
    {
        $this->addSql('DELETE FROM movement_actor WHERE user_id IS NULL');
        $this->addSql('ALTER TABLE movement_actor DROP FOREIGN KEY FK_B9CF81ECA76ED395');
        $this->addSql('ALTER TABLE movement_actor DROP CONSTRAINT chk_movement_actor_owner');
        $this->addSql('ALTER TABLE movement_actor DROP INDEX uniq_movement_user, DROP INDEX uniq_movement_guest, DROP guest_key, DROP guest_label, DROP removed_at_ms, MODIFY id INT UNSIGNED NOT NULL, MODIFY user_id INT UNSIGNED NOT NULL');
        $this->addSql('ALTER TABLE movement_actor DROP PRIMARY KEY, DROP id, ADD PRIMARY KEY (user_id)');
        $this->addSql('ALTER TABLE movement_actor ADD CONSTRAINT FK_B9CF81ECA76ED395 FOREIGN KEY (user_id) REFERENCES user_account (id) ON DELETE CASCADE');
    }
}
