<?php

declare(strict_types=1);

namespace App\Migrations;

use Doctrine\DBAL\Schema\Schema;
use Doctrine\Migrations\AbstractMigration;

/**
 * Game settings that administrators change at run time (App\Settings\GameSettings), starting
 * with the guest play switch. Additive: the previous release ignores the table.
 *
 * Rollback: down() drops the table. A missing row reads as the default, so after a rollback
 * and a new up() guest play is on again until an administrator turns it off.
 */
final class Version20261213190000 extends AbstractMigration
{
    public function getDescription(): string
    {
        return 'Game settings (guest play switch)';
    }

    public function up(Schema $schema): void
    {
        $this->addSql('CREATE TABLE game_setting (name VARCHAR(64) NOT NULL, value VARCHAR(255) NOT NULL, updated_at DATETIME NOT NULL, updated_by_id INT UNSIGNED DEFAULT NULL, INDEX IDX_AB6C7B7896DBBDE (updated_by_id), PRIMARY KEY (name)) DEFAULT CHARACTER SET utf8mb4');
        $this->addSql('ALTER TABLE game_setting ADD CONSTRAINT FK_AB6C7B7896DBBDE FOREIGN KEY (updated_by_id) REFERENCES user_account (id) ON DELETE SET NULL');
    }

    public function down(Schema $schema): void
    {
        $this->addSql('DROP TABLE game_setting');
    }
}
