<?php

declare(strict_types=1);

namespace App\Migrations;

use Doctrine\DBAL\Schema\Schema;
use Doctrine\Migrations\AbstractMigration;

final class Version20261214200000 extends AbstractMigration
{
    public function getDescription(): string
    {
        return 'Keep what each hold and entrepot stack cost, for the average purchase price';
    }

    public function up(Schema $schema): void
    {
        // Existing cargo keeps NULL: its cost was never recorded, so the board shows it as unknown.
        $this->addSql('ALTER TABLE captain_cargo ADD cost_minor BIGINT UNSIGNED DEFAULT NULL');
    }

    public function down(Schema $schema): void
    {
        $this->addSql('ALTER TABLE captain_cargo DROP cost_minor');
    }
}
