<?php

declare(strict_types=1);

namespace App\Migrations;

use Doctrine\DBAL\Schema\Schema;
use Doctrine\Migrations\AbstractMigration;

/**
 * Captain state, interim berth claim, action receipts and the ledger (docs/decisions.md 2026-12-13).
 * Additive: new tables only, so the previous release keeps working against this schema.
 * Doctrine does not map CHECK constraints; they are added here by hand.
 *
 * Rollback: down() drops the six tables and every captain, receipt and ledger row with them.
 * Development only; a code rollback on the host never runs down(). Back up first.
 */
final class Version20261213120404 extends AbstractMigration
{
    public function getDescription(): string
    {
        return 'Captain, cargo, ship items, interim berth claim, action receipts and ledger';
    }

    public function up(Schema $schema): void
    {
        $this->addSql('CREATE TABLE action_receipt (id BIGINT UNSIGNED AUTO_INCREMENT NOT NULL, command_id VARCHAR(64) NOT NULL, command VARCHAR(32) NOT NULL, request_hash BINARY(32) NOT NULL, response JSON NOT NULL, revision_after INT UNSIGNED NOT NULL, created_at DATETIME NOT NULL, captain_id INT UNSIGNED NOT NULL, INDEX idx_receipt_recent (captain_id, id), UNIQUE INDEX uniq_receipt_command (captain_id, command_id), INDEX IDX_893B3EA43346729B (captain_id), PRIMARY KEY (id)) DEFAULT CHARACTER SET utf8mb4');
        $this->addSql('CREATE TABLE captain (id INT UNSIGNED AUTO_INCREMENT NOT NULL, purse_minor BIGINT UNSIGNED NOT NULL, active_hull VARCHAR(32) NOT NULL, look JSON NOT NULL, guide_enabled TINYINT DEFAULT 1 NOT NULL, guide_oil_units INT UNSIGNED DEFAULT 0 NOT NULL, guide_stored_oil_units INT UNSIGNED DEFAULT 0 NOT NULL, guide_profit_minor BIGINT UNSIGNED DEFAULT 0 NOT NULL, revision INT UNSIGNED DEFAULT 1 NOT NULL, created_at DATETIME NOT NULL, updated_at DATETIME NOT NULL, user_id INT UNSIGNED NOT NULL, UNIQUE INDEX uniq_captain_user (user_id), PRIMARY KEY (id), CONSTRAINT chk_captain_purse CHECK (purse_minor <= 1000000000000), CONSTRAINT chk_captain_profit CHECK (guide_profit_minor <= 1000000000000)) DEFAULT CHARACTER SET utf8mb4');
        $this->addSql('CREATE TABLE captain_berth_claim (docked_at VARCHAR(32) DEFAULT NULL, origin_id VARCHAR(32) NOT NULL, departed_at_ms BIGINT NOT NULL, rejected_docks INT UNSIGNED DEFAULT 0 NOT NULL, captain_id INT UNSIGNED NOT NULL, PRIMARY KEY (captain_id), CONSTRAINT chk_berth_departed CHECK (departed_at_ms >= 0)) DEFAULT CHARACTER SET utf8mb4');
        $this->addSql('CREATE TABLE captain_cargo (store ENUM(\'hold\', \'entrepot\') NOT NULL, commodity_id VARCHAR(32) NOT NULL, units INT UNSIGNED NOT NULL, captain_id INT UNSIGNED NOT NULL, INDEX IDX_511BA4E53346729B (captain_id), PRIMARY KEY (captain_id, store, commodity_id), CONSTRAINT chk_cargo_units CHECK (units > 0)) DEFAULT CHARACTER SET utf8mb4');
        $this->addSql('CREATE TABLE captain_ship_item (item_id VARCHAR(32) NOT NULL, price_paid_minor BIGINT UNSIGNED NOT NULL, acquired_at DATETIME NOT NULL, captain_id INT UNSIGNED NOT NULL, INDEX IDX_FC35D09B3346729B (captain_id), PRIMARY KEY (captain_id, item_id), CONSTRAINT chk_item_price CHECK (price_paid_minor <= 1000000000000)) DEFAULT CHARACTER SET utf8mb4');
        $this->addSql('CREATE TABLE ledger_entry (id BIGINT UNSIGNED AUTO_INCREMENT NOT NULL, account ENUM(\'purse\', \'hold\', \'entrepot\') NOT NULL, asset VARCHAR(32) NOT NULL, delta BIGINT NOT NULL, balance_after BIGINT UNSIGNED NOT NULL, counterparty VARCHAR(48) NOT NULL, occurred_at DATETIME NOT NULL, captain_id INT UNSIGNED NOT NULL, receipt_id BIGINT UNSIGNED NOT NULL, INDEX idx_ledger_captain (captain_id, account, asset, id), INDEX idx_ledger_receipt (receipt_id), INDEX IDX_64272A693346729B (captain_id), PRIMARY KEY (id), CONSTRAINT chk_ledger_delta CHECK (delta <> 0), CONSTRAINT chk_ledger_balance CHECK (balance_after <= 1000000000000)) DEFAULT CHARACTER SET utf8mb4');
        $this->addSql('ALTER TABLE action_receipt ADD CONSTRAINT FK_893B3EA43346729B FOREIGN KEY (captain_id) REFERENCES captain (id) ON DELETE CASCADE');
        $this->addSql('ALTER TABLE captain ADD CONSTRAINT FK_AE35BF5BA76ED395 FOREIGN KEY (user_id) REFERENCES user_account (id) ON DELETE CASCADE');
        $this->addSql('ALTER TABLE captain_berth_claim ADD CONSTRAINT FK_FBEF62393346729B FOREIGN KEY (captain_id) REFERENCES captain (id) ON DELETE CASCADE');
        $this->addSql('ALTER TABLE captain_cargo ADD CONSTRAINT FK_511BA4E53346729B FOREIGN KEY (captain_id) REFERENCES captain (id) ON DELETE CASCADE');
        $this->addSql('ALTER TABLE captain_ship_item ADD CONSTRAINT FK_FC35D09B3346729B FOREIGN KEY (captain_id) REFERENCES captain (id) ON DELETE CASCADE');
        $this->addSql('ALTER TABLE ledger_entry ADD CONSTRAINT FK_64272A693346729B FOREIGN KEY (captain_id) REFERENCES captain (id) ON DELETE CASCADE');
        $this->addSql('ALTER TABLE ledger_entry ADD CONSTRAINT FK_64272A692B5CA896 FOREIGN KEY (receipt_id) REFERENCES action_receipt (id) ON DELETE CASCADE');
    }

    public function down(Schema $schema): void
    {
        $this->addSql('ALTER TABLE action_receipt DROP FOREIGN KEY FK_893B3EA43346729B');
        $this->addSql('ALTER TABLE captain DROP FOREIGN KEY FK_AE35BF5BA76ED395');
        $this->addSql('ALTER TABLE captain_berth_claim DROP FOREIGN KEY FK_FBEF62393346729B');
        $this->addSql('ALTER TABLE captain_cargo DROP FOREIGN KEY FK_511BA4E53346729B');
        $this->addSql('ALTER TABLE captain_ship_item DROP FOREIGN KEY FK_FC35D09B3346729B');
        $this->addSql('ALTER TABLE ledger_entry DROP FOREIGN KEY FK_64272A693346729B');
        $this->addSql('ALTER TABLE ledger_entry DROP FOREIGN KEY FK_64272A692B5CA896');
        $this->addSql('DROP TABLE action_receipt');
        $this->addSql('DROP TABLE captain');
        $this->addSql('DROP TABLE captain_berth_claim');
        $this->addSql('DROP TABLE captain_cargo');
        $this->addSql('DROP TABLE captain_ship_item');
        $this->addSql('DROP TABLE ledger_entry');
    }
}
