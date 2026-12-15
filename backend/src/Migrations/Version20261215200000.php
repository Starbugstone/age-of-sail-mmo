<?php

declare(strict_types=1);

namespace App\Migrations;

use Doctrine\DBAL\Schema\Schema;
use Doctrine\Migrations\AbstractMigration;

/**
 * Additive: three new tables and one secondary index on action_receipt. Rolling back drops the
 * recorded price history (charts start again from the live price) and the index; no other table
 * changes, so down() is safe at any time and up() can run again afterwards.
 */
final class Version20261215200000 extends AbstractMigration
{
    public function getDescription(): string
    {
        return 'Record half-hourly market price history and read trade volumes by time';
    }

    public function isTransactional(): bool
    {
        return false;
    }

    public function up(Schema $schema): void
    {
        $this->addSql('CREATE TABLE IF NOT EXISTS market_history (settlement_id VARCHAR(32) NOT NULL, commodity_id VARCHAR(32) NOT NULL, tick INT UNSIGNED NOT NULL, buy_minor INT UNSIGNED NOT NULL, sell_minor INT UNSIGNED NOT NULL, bought_units INT UNSIGNED NOT NULL, sold_units INT UNSIGNED NOT NULL, INDEX idx_market_history_tick (tick), PRIMARY KEY (settlement_id, commodity_id, tick)) DEFAULT CHARACTER SET utf8mb4');
        $this->addSql('CREATE TABLE IF NOT EXISTS market_history_tick (tick INT UNSIGNED NOT NULL, cutoff DATETIME NOT NULL, recorded_at DATETIME NOT NULL, lines_written INT UNSIGNED NOT NULL, rows_pruned INT UNSIGNED NOT NULL, duration_ms INT UNSIGNED NOT NULL, PRIMARY KEY (tick)) DEFAULT CHARACTER SET utf8mb4');
        $this->addSql('CREATE TABLE IF NOT EXISTS market_history_last (settlement_id VARCHAR(32) NOT NULL, commodity_id VARCHAR(32) NOT NULL, tick INT UNSIGNED NOT NULL, buy_minor INT UNSIGNED NOT NULL, sell_minor INT UNSIGNED NOT NULL, PRIMARY KEY (settlement_id, commodity_id)) DEFAULT CHARACTER SET utf8mb4');
        $this->addSql('CREATE INDEX IF NOT EXISTS idx_receipt_command_time ON action_receipt (command, created_at)');
    }

    public function down(Schema $schema): void
    {
        $this->addSql('DROP INDEX IF EXISTS idx_receipt_command_time ON action_receipt');
        $this->addSql('DROP TABLE IF EXISTS market_history_last');
        $this->addSql('DROP TABLE IF EXISTS market_history_tick');
        $this->addSql('DROP TABLE IF EXISTS market_history');
    }
}
