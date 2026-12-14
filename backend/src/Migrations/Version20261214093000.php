<?php

declare(strict_types=1);

namespace App\Migrations;

use Doctrine\DBAL\Schema\Schema;
use Doctrine\Migrations\AbstractMigration;

final class Version20261214093000 extends AbstractMigration
{
    public function getDescription(): string
    {
        return 'One expiring greeting per movement actor';
    }

    public function up(Schema $schema): void
    {
        $this->addSql('ALTER TABLE movement_actor ADD hail_target INT UNSIGNED DEFAULT NULL, ADD hail_until_ms BIGINT DEFAULT NULL');
    }

    public function down(Schema $schema): void
    {
        $this->addSql('ALTER TABLE movement_actor DROP hail_target, DROP hail_until_ms');
    }
}
