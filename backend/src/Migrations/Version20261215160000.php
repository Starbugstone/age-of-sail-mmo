<?php

declare(strict_types=1);

namespace App\Migrations;

use Doctrine\DBAL\Schema\Schema;
use Doctrine\Migrations\AbstractMigration;

final class Version20261215160000 extends AbstractMigration
{
    public function getDescription(): string
    {
        return 'Remember the fishing ground where each active cast began';
    }

    public function isTransactional(): bool
    {
        return false;
    }

    public function up(Schema $schema): void
    {
        $this->addSql('ALTER TABLE movement_actor ADD IF NOT EXISTS cast_ground VARCHAR(64) DEFAULT NULL');
    }

    public function down(Schema $schema): void
    {
        $this->addSql('ALTER TABLE movement_actor DROP IF EXISTS cast_ground');
    }
}
