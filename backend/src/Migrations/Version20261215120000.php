<?php

declare(strict_types=1);

namespace App\Migrations;

use Doctrine\DBAL\Schema\Schema;
use Doctrine\Migrations\AbstractMigration;

final class Version20261215120000 extends AbstractMigration
{
    public function getDescription(): string
    {
        return 'Remember fitted gear on the sailing ship and each offline voyage at departure';
    }

    public function isTransactional(): bool
    {
        return false;
    }

    public function up(Schema $schema): void
    {
        $this->addSql('ALTER TABLE movement_actor ADD IF NOT EXISTS refits SMALLINT UNSIGNED DEFAULT 0 NOT NULL');
        $this->addSql('ALTER TABLE movement_voyage ADD IF NOT EXISTS refits SMALLINT UNSIGNED DEFAULT 0 NOT NULL');
    }

    public function down(Schema $schema): void
    {
        $this->addSql('ALTER TABLE movement_voyage DROP IF EXISTS refits');
        $this->addSql('ALTER TABLE movement_actor DROP IF EXISTS refits');
    }
}
