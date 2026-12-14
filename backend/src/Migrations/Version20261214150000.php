<?php

declare(strict_types=1);

namespace App\Migrations;

use Doctrine\DBAL\Schema\Schema;
use Doctrine\Migrations\AbstractMigration;

final class Version20261214150000 extends AbstractMigration
{
    public function getDescription(): string
    {
        return 'Merchant assignments and editable town stock policies';
    }

    public function up(Schema $schema): void
    {
        $this->addSql('CREATE TABLE merchant_assignment (npc_id INT NOT NULL, revision INT NOT NULL, original_route INT DEFAULT NULL, route_id INT DEFAULT NULL, name VARCHAR(48) NOT NULL, hull_id VARCHAR(32) NOT NULL, phase_ms BIGINT NOT NULL, since_ms BIGINT NOT NULL, until_ms BIGINT DEFAULT NULL, trades TINYINT(1) NOT NULL, INDEX idx_merchant_name (name, until_ms), INDEX idx_original_route (original_route), INDEX idx_assigned_route (route_id, until_ms), PRIMARY KEY (npc_id, revision)) DEFAULT CHARACTER SET utf8mb4');
        $this->addSql('ALTER TABLE port_stock ADD base_minor INT DEFAULT NULL, ADD reserve_units INT DEFAULT NULL, ADD recovery_units INT DEFAULT NULL, ADD revision INT DEFAULT 0 NOT NULL');
    }

    public function down(Schema $schema): void
    {
        $this->addSql('ALTER TABLE port_stock DROP base_minor, DROP reserve_units, DROP recovery_units, DROP revision');
        $this->addSql('DROP TABLE merchant_assignment');
    }
}
