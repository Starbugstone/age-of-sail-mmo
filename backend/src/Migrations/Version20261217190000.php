<?php

declare(strict_types=1);

namespace App\Migrations;

use Doctrine\DBAL\Schema\Schema;
use Doctrine\Migrations\AbstractMigration;

final class Version20261217190000 extends AbstractMigration
{
    public function isTransactional(): bool
    {
        return false;
    }

    public function up(Schema $schema): void
    {
        $this->addSql('CREATE TABLE fleet_bank (
            user_id INT UNSIGNED PRIMARY KEY, balance_minor BIGINT UNSIGNED NOT NULL DEFAULT 0 CHECK (balance_minor <= 1000000000000),
            revision BIGINT UNSIGNED NOT NULL DEFAULT 0,
            FOREIGN KEY (user_id) REFERENCES user_account(id) ON DELETE CASCADE
        ) ENGINE=InnoDB');
        $this->addSql('INSERT INTO fleet_bank (user_id) SELECT id FROM user_account');
        $this->addSql('CREATE TABLE fleet_bank_entry (
            user_id INT UNSIGNED NOT NULL, revision BIGINT UNSIGNED NOT NULL,
            receipt_id BIGINT UNSIGNED NOT NULL, counterparty VARCHAR(24) NOT NULL,
            delta BIGINT NOT NULL CHECK (delta <> 0), balance_after BIGINT UNSIGNED NOT NULL,
            PRIMARY KEY (user_id, revision), UNIQUE uniq_bank_receipt (receipt_id, counterparty),
            FOREIGN KEY (user_id) REFERENCES user_account(id) ON DELETE CASCADE,
            FOREIGN KEY (receipt_id) REFERENCES action_receipt(id) ON DELETE CASCADE
        ) ENGINE=InnoDB');
    }

    public function down(Schema $schema): void
    {
        $this->addSql('DROP TABLE fleet_bank_entry');
        $this->addSql('DROP TABLE fleet_bank');
    }
}
