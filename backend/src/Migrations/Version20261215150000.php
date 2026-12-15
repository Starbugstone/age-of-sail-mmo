<?php

declare(strict_types=1);

namespace App\Migrations;

use Doctrine\DBAL\Schema\Schema;
use Doctrine\Migrations\AbstractMigration;

final class Version20261215150000 extends AbstractMigration
{
    public function getDescription(): string
    {
        return 'Remember mute and sound levels for all captains of an account';
    }

    public function isTransactional(): bool
    {
        return false;
    }

    public function up(Schema $schema): void
    {
        $this->addSql('ALTER TABLE user_account
            ADD IF NOT EXISTS sound_muted TINYINT DEFAULT 0 NOT NULL,
            ADD IF NOT EXISTS sound_volume SMALLINT UNSIGNED DEFAULT 60 NOT NULL,
            ADD IF NOT EXISTS sound_ambient SMALLINT UNSIGNED DEFAULT 100 NOT NULL,
            ADD IF NOT EXISTS sound_effects SMALLINT UNSIGNED DEFAULT 100 NOT NULL,
            ADD IF NOT EXISTS sound_revision INT UNSIGNED DEFAULT 0 NOT NULL');
    }

    public function down(Schema $schema): void
    {
        $this->addSql('ALTER TABLE user_account
            DROP IF EXISTS sound_muted,
            DROP IF EXISTS sound_volume,
            DROP IF EXISTS sound_ambient,
            DROP IF EXISTS sound_effects,
            DROP IF EXISTS sound_revision');
    }
}
