<?php

declare(strict_types=1);

namespace App\Migrations;

use Doctrine\DBAL\Schema\Schema;
use Doctrine\Migrations\AbstractMigration;

final class Version20261214160000 extends AbstractMigration
{
    public function getDescription(): string
    {
        return 'Hold unit prices between market ticks and share docked town walks';
    }

    public function up(Schema $schema): void
    {
        $this->addSql('ALTER TABLE port_stock ADD price_stock INT DEFAULT NULL');
        $this->addSql('ALTER TABLE movement_actor ADD town_walk JSON DEFAULT NULL');
    }

    public function down(Schema $schema): void
    {
        $this->addSql('ALTER TABLE movement_actor DROP town_walk');
        $this->addSql('ALTER TABLE port_stock DROP price_stock');
    }
}
