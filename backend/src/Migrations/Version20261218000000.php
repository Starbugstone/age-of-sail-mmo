<?php

declare(strict_types=1);

namespace App\Migrations;

use Doctrine\DBAL\Schema\Schema;
use Doctrine\Migrations\AbstractMigration;

final class Version20261218000000 extends AbstractMigration
{
    public function isTransactional(): bool
    {
        return false;
    }

    public function up(Schema $schema): void
    {
        $this->addSql('CREATE INDEX idx_stock_change_time ON market_stock_change (changed_ms)');
    }

    public function down(Schema $schema): void
    {
        $this->addSql('DROP INDEX idx_stock_change_time ON market_stock_change');
    }
}
