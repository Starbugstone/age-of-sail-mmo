<?php

declare(strict_types=1);

namespace App\Migrations;

use Doctrine\DBAL\Schema\Schema;
use Doctrine\Migrations\AbstractMigration;

final class Version20261217220000 extends AbstractMigration
{
    public function isTransactional(): bool
    {
        return false;
    }

    public function up(Schema $schema): void
    {
        $this->addSql('CREATE TABLE market_book_entry (
            account_id INT UNSIGNED NOT NULL, port_id VARCHAR(32) NOT NULL,
            observed_at BIGINT NOT NULL, source VARCHAR(16) NOT NULL, source_ref VARCHAR(64) DEFAULT NULL,
            snapshot JSON NOT NULL, PRIMARY KEY(account_id, port_id),
            FOREIGN KEY(account_id) REFERENCES user_account(id) ON DELETE CASCADE
        ) ENGINE=InnoDB');
        $this->addSql('CREATE TABLE market_stock_change (
            port_id VARCHAR(32) NOT NULL, commodity_id VARCHAR(32) NOT NULL,
            changed_ms BIGINT NOT NULL, previous_state JSON NOT NULL,
            PRIMARY KEY(port_id, commodity_id, changed_ms)
        ) ENGINE=InnoDB');
    }

    public function down(Schema $schema): void
    {
        $this->addSql('DROP TABLE market_stock_change');
        $this->addSql('DROP TABLE market_book_entry');
        $this->addSql("DELETE FROM game_setting WHERE name = 'market_fog'");
    }
}
