<?php

declare(strict_types=1);

namespace App\Migrations;

use Doctrine\DBAL\Schema\Schema;
use Doctrine\Migrations\AbstractMigration;

final class Version20261214120000 extends AbstractMigration
{
    public function getDescription(): string
    {
        return 'Anchor and fishing state, and last applied merchant flow';
    }

    public function up(Schema $schema): void
    {
        $this->addSql('ALTER TABLE movement_actor ADD anchored TINYINT(1) DEFAULT 0 NOT NULL, ADD cast_ms BIGINT DEFAULT NULL, ADD fish_ready_ms BIGINT DEFAULT NULL');
        $this->addSql('ALTER TABLE port_stock ADD merchant_flow INT DEFAULT 0 NOT NULL');
    }

    public function down(Schema $schema): void
    {
        $this->addSql('ALTER TABLE movement_actor DROP anchored, DROP cast_ms, DROP fish_ready_ms');
        $this->addSql('ALTER TABLE port_stock DROP merchant_flow');
    }
}
