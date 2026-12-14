<?php

declare(strict_types=1);

namespace App\Migrations;

use Doctrine\DBAL\Schema\Schema;
use Doctrine\Migrations\AbstractMigration;

/**
 * Several captains per account (docs/captains.md). An account may now own several captain rows
 * and plays the one user_account.active_captain_id names; each captain sails its own
 * movement_actor row (captain_id), so a captain on a long voyage keeps sailing while the account
 * plays another. Existing captains and their ships are carried over: each account's one captain
 * becomes its active captain and keeps its movement row.
 *
 * Rollback: not additive. The previous release keys captain and movement rows by account and
 * needs the unique user_id indexes back, so roll the code back only after down(), which refuses
 * while any account has more than one captain or captain-owned ship. A registered ship without a
 * captain row (an account that sailed but never traded) keeps captain_id NULL until its account
 * gets a captain (App\Captain\CaptainStore::seed adopts it).
 */
final class Version20261214170000 extends AbstractMigration
{
    public function getDescription(): string
    {
        return 'Several captains per account: names, home ports, the active captain, per-account limits and one ship per captain';
    }

    public function up(Schema $schema): void
    {
        // The foreign keys on user_id need an index: add the plain one before dropping the unique one.
        $this->addSql('ALTER TABLE captain ADD INDEX idx_captain_user (user_id)');
        $this->addSql('ALTER TABLE captain DROP INDEX uniq_captain_user');
        $this->addSql('ALTER TABLE captain ADD name VARCHAR(24) DEFAULT NULL, ADD home_port VARCHAR(32) DEFAULT NULL');
        $this->addSql('CREATE UNIQUE INDEX uniq_captain_name ON captain (name)');

        $this->addSql('ALTER TABLE movement_actor ADD INDEX idx_movement_user (user_id)');
        $this->addSql('ALTER TABLE movement_actor DROP INDEX uniq_movement_user');
        $this->addSql('ALTER TABLE movement_actor ADD captain_id INT UNSIGNED DEFAULT NULL');
        $this->addSql('ALTER TABLE movement_actor ADD CONSTRAINT FK_B9CF81EC3346729B FOREIGN KEY (captain_id) REFERENCES captain (id) ON DELETE CASCADE');
        $this->addSql('CREATE UNIQUE INDEX uniq_movement_captain ON movement_actor (captain_id)');

        $this->addSql('ALTER TABLE user_account ADD active_captain_id INT UNSIGNED DEFAULT NULL, ADD captain_limit SMALLINT UNSIGNED DEFAULT NULL');

        // Before this release user_id was unique in both tables: each join matches at most one row.
        $this->addSql('UPDATE movement_actor m JOIN captain c ON c.user_id = m.user_id SET m.captain_id = c.id WHERE m.user_id IS NOT NULL');
        $this->addSql('UPDATE user_account u JOIN captain c ON c.user_id = u.id SET u.active_captain_id = c.id');
    }

    public function down(Schema $schema): void
    {
        $this->abortIf(
            (int) $this->connection->fetchOne('SELECT COUNT(*) FROM (SELECT user_id FROM captain GROUP BY user_id HAVING COUNT(*) > 1) several') > 0,
            'Some accounts have several captains: the previous schema allows one. Retire the extra captains first.',
        );
        $this->abortIf(
            (int) $this->connection->fetchOne('SELECT COUNT(*) FROM (SELECT user_id FROM movement_actor WHERE user_id IS NOT NULL GROUP BY user_id HAVING COUNT(*) > 1) several') > 0,
            'Some accounts have several ships: the previous schema allows one.',
        );
        $this->addSql('ALTER TABLE user_account DROP active_captain_id, DROP captain_limit');

        $this->addSql('ALTER TABLE movement_actor DROP FOREIGN KEY FK_B9CF81EC3346729B');
        $this->addSql('DROP INDEX uniq_movement_captain ON movement_actor');
        $this->addSql('ALTER TABLE movement_actor DROP captain_id');
        $this->addSql('ALTER TABLE movement_actor ADD UNIQUE INDEX uniq_movement_user (user_id)');
        $this->addSql('ALTER TABLE movement_actor DROP INDEX idx_movement_user');

        $this->addSql('DROP INDEX uniq_captain_name ON captain');
        $this->addSql('ALTER TABLE captain DROP name, DROP home_port');
        $this->addSql('ALTER TABLE captain ADD UNIQUE INDEX uniq_captain_user (user_id)');
        $this->addSql('ALTER TABLE captain DROP INDEX idx_captain_user');
    }
}
