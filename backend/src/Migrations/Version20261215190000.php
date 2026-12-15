<?php

declare(strict_types=1);

namespace App\Migrations;

use Doctrine\DBAL\Schema\Schema;
use Doctrine\Migrations\AbstractMigration;

/**
 * The market moves feed (docs/economy.md#market-moves). Additive: an older release ignores the
 * new table and columns. down() drops the feed, every captain's watched goods and seen mark, and
 * every account's name opt-out; trades, receipts and ledger rows are untouched.
 */
final class Version20261215190000 extends AbstractMigration
{
    public function getDescription(): string
    {
        return 'Add the market moves feed, watched goods per captain and the account name opt-out';
    }

    public function up(Schema $schema): void
    {
        $this->addSql('CREATE TABLE market_move (id BIGINT UNSIGNED AUTO_INCREMENT NOT NULL, kind VARCHAR(16) NOT NULL, settlement_id VARCHAR(32) DEFAULT NULL, commodity_id VARCHAR(32) DEFAULT NULL, side VARCHAR(8) DEFAULT NULL, units INT UNSIGNED DEFAULT NULL, price_before_minor INT UNSIGNED DEFAULT NULL, price_after_minor INT UNSIGNED DEFAULT NULL, move_bp INT DEFAULT NULL, created_at DATETIME NOT NULL, receipt_id BIGINT UNSIGNED DEFAULT NULL, captain_id INT UNSIGNED DEFAULT NULL, INDEX idx_move_commodity (commodity_id, id), INDEX idx_move_created (created_at), UNIQUE INDEX uniq_move_receipt (receipt_id), INDEX IDX_A032CEC83346729B (captain_id), PRIMARY KEY (id)) DEFAULT CHARACTER SET utf8mb4');
        $this->addSql('ALTER TABLE market_move ADD CONSTRAINT FK_A032CEC82B5CA896 FOREIGN KEY (receipt_id) REFERENCES action_receipt (id) ON DELETE CASCADE');
        $this->addSql('ALTER TABLE market_move ADD CONSTRAINT FK_A032CEC83346729B FOREIGN KEY (captain_id) REFERENCES captain (id) ON DELETE CASCADE');
        $this->addSql('ALTER TABLE captain ADD watched_goods JSON DEFAULT NULL, ADD market_moves_seen_id BIGINT UNSIGNED DEFAULT NULL');
        // Names are shown by default (docs/decisions.md, 2026-12-15): every existing account starts opted in.
        $this->addSql('ALTER TABLE user_account ADD market_name_hidden TINYINT DEFAULT 0 NOT NULL');
    }

    public function down(Schema $schema): void
    {
        $this->addSql('ALTER TABLE market_move DROP FOREIGN KEY FK_A032CEC82B5CA896');
        $this->addSql('ALTER TABLE market_move DROP FOREIGN KEY FK_A032CEC83346729B');
        $this->addSql('DROP TABLE market_move');
        $this->addSql('ALTER TABLE captain DROP watched_goods, DROP market_moves_seen_id');
        $this->addSql('ALTER TABLE user_account DROP market_name_hidden');
    }
}
