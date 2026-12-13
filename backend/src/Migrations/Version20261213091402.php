<?php

declare(strict_types=1);

namespace App\Migrations;

use Doctrine\DBAL\Schema\Schema;
use Doctrine\Migrations\AbstractMigration;

/**
 * Accounts, email tokens, audit log, player presence, online samples and the PDO session table.
 *
 * Rollback: down() drops every table, so all accounts and logs are lost. Back up first
 * (docs/deployment.md#database-backups-and-rollback); a code rollback never runs down().
 */
final class Version20261213091402 extends AbstractMigration
{
    public function getDescription(): string
    {
        return 'Accounts, email tokens, audit log, presence, online samples and sessions';
    }

    public function up(Schema $schema): void
    {
        $this->addSql('CREATE TABLE audit_event (id BIGINT UNSIGNED AUTO_INCREMENT NOT NULL, occurred_at DATETIME NOT NULL, type VARCHAR(48) NOT NULL, subject_label VARCHAR(64) DEFAULT NULL, ip VARCHAR(45) DEFAULT NULL, context JSON NOT NULL, actor_id INT UNSIGNED DEFAULT NULL, subject_id INT UNSIGNED DEFAULT NULL, INDEX idx_audit_occurred (occurred_at), INDEX idx_audit_type_occurred (type, occurred_at), INDEX idx_audit_subject (subject_id, id), INDEX idx_audit_actor (actor_id, id), INDEX IDX_3CE56E5010DAF24A (actor_id), INDEX IDX_3CE56E5023EDC87 (subject_id), PRIMARY KEY (id)) DEFAULT CHARACTER SET utf8mb4');
        $this->addSql('CREATE TABLE email_token (id INT UNSIGNED AUTO_INCREMENT NOT NULL, purpose VARCHAR(16) NOT NULL, token_hash VARCHAR(64) NOT NULL, expires_at DATETIME NOT NULL, created_at DATETIME NOT NULL, used_at DATETIME DEFAULT NULL, user_id INT UNSIGNED NOT NULL, INDEX idx_email_token_expires (expires_at), UNIQUE INDEX uniq_email_token_hash (token_hash), INDEX IDX_C27AE0B4A76ED395 (user_id), PRIMARY KEY (id)) DEFAULT CHARACTER SET utf8mb4');
        $this->addSql('CREATE TABLE online_sample (sampled_at DATETIME NOT NULL, online INT UNSIGNED NOT NULL, at_sea INT UNSIGNED NOT NULL, PRIMARY KEY (sampled_at)) DEFAULT CHARACTER SET utf8mb4');
        $this->addSql('CREATE TABLE player_presence (scene_id VARCHAR(64) NOT NULL, x DOUBLE PRECISION NOT NULL, z DOUBLE PRECISION NOT NULL, heading_deg DOUBLE PRECISION NOT NULL, speed_kn DOUBLE PRECISION DEFAULT NULL, reported_at_ms BIGINT NOT NULL, lease_until_ms BIGINT NOT NULL, revision INT UNSIGNED NOT NULL, rejected_reports INT UNSIGNED DEFAULT 0 NOT NULL, user_id INT UNSIGNED NOT NULL, INDEX idx_presence_lease (lease_until_ms), PRIMARY KEY (user_id)) DEFAULT CHARACTER SET utf8mb4');
        $this->addSql('CREATE TABLE user_account (id INT UNSIGNED AUTO_INCREMENT NOT NULL, email VARCHAR(180) NOT NULL, display_name VARCHAR(24) NOT NULL, password VARCHAR(255) NOT NULL, roles JSON NOT NULL, created_at DATETIME NOT NULL, email_verified_at DATETIME DEFAULT NULL, last_login_at DATETIME DEFAULT NULL, suspended_at DATETIME DEFAULT NULL, suspension_reason VARCHAR(255) DEFAULT NULL, session_version INT UNSIGNED DEFAULT 1 NOT NULL, INDEX idx_user_created_at (created_at), UNIQUE INDEX uniq_user_email (email), UNIQUE INDEX uniq_user_display_name (display_name), PRIMARY KEY (id)) DEFAULT CHARACTER SET utf8mb4');
        // Schema expected by Symfony's PdoSessionHandler for MySQL/MariaDB.
        $this->addSql('CREATE TABLE sessions (sess_id VARBINARY(128) NOT NULL PRIMARY KEY, sess_data BLOB NOT NULL, sess_lifetime INT UNSIGNED NOT NULL, sess_time INT UNSIGNED NOT NULL, INDEX sessions_sess_lifetime_idx (sess_lifetime)) COLLATE utf8mb4_bin, ENGINE = InnoDB');
        $this->addSql('ALTER TABLE audit_event ADD CONSTRAINT FK_3CE56E5010DAF24A FOREIGN KEY (actor_id) REFERENCES user_account (id) ON DELETE SET NULL');
        $this->addSql('ALTER TABLE audit_event ADD CONSTRAINT FK_3CE56E5023EDC87 FOREIGN KEY (subject_id) REFERENCES user_account (id) ON DELETE SET NULL');
        $this->addSql('ALTER TABLE email_token ADD CONSTRAINT FK_C27AE0B4A76ED395 FOREIGN KEY (user_id) REFERENCES user_account (id) ON DELETE CASCADE');
        $this->addSql('ALTER TABLE player_presence ADD CONSTRAINT FK_6FA08645A76ED395 FOREIGN KEY (user_id) REFERENCES user_account (id) ON DELETE CASCADE');
    }

    public function down(Schema $schema): void
    {
        $this->addSql('ALTER TABLE audit_event DROP FOREIGN KEY FK_3CE56E5010DAF24A');
        $this->addSql('ALTER TABLE audit_event DROP FOREIGN KEY FK_3CE56E5023EDC87');
        $this->addSql('ALTER TABLE email_token DROP FOREIGN KEY FK_C27AE0B4A76ED395');
        $this->addSql('ALTER TABLE player_presence DROP FOREIGN KEY FK_6FA08645A76ED395');
        $this->addSql('DROP TABLE audit_event');
        $this->addSql('DROP TABLE email_token');
        $this->addSql('DROP TABLE online_sample');
        $this->addSql('DROP TABLE player_presence');
        $this->addSql('DROP TABLE user_account');
        $this->addSql('DROP TABLE sessions');
    }
}
