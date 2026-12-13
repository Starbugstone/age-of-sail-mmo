<?php

declare(strict_types=1);

namespace App\Migrations;

use Doctrine\DBAL\Schema\Schema;
use Doctrine\Migrations\AbstractMigration;

final class Version20261213193000 extends AbstractMigration
{
    public function up(Schema $schema): void
    {
        $this->addSql('CREATE TABLE port_stock (settlement_id VARCHAR(32) NOT NULL, commodity_id VARCHAR(32) NOT NULL, units INT UNSIGNED NOT NULL, tick INT UNSIGNED NOT NULL, PRIMARY KEY (settlement_id, commodity_id)) DEFAULT CHARACTER SET utf8mb4');
    }

    public function down(Schema $schema): void
    {
        $this->addSql('DROP TABLE port_stock');
    }
}
