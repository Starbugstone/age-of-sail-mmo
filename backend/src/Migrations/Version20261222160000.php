<?php

declare(strict_types=1);

namespace App\Migrations;

use Doctrine\DBAL\Schema\Schema;
use Doctrine\Migrations\AbstractMigration;

final class Version20261222160000 extends AbstractMigration
{
    public function getDescription(): string
    {
        return 'Keep the provisions of supplied outposts and what each fleet last saw there';
    }

    public function isTransactional(): bool
    {
        return false;
    }

    public function up(Schema $schema): void
    {
        $this->addSql('CREATE TABLE outpost_stock (
            outpost_id VARCHAR(32) NOT NULL, commodity_id VARCHAR(32) NOT NULL,
            units INT UNSIGNED NOT NULL, tick INT UNSIGNED NOT NULL,
            PRIMARY KEY(outpost_id, commodity_id)
        ) ENGINE=InnoDB');
        $this->addSql('CREATE TABLE outpost_sighting (
            account_id INT UNSIGNED NOT NULL, outpost_id VARCHAR(32) NOT NULL,
            observed_at BIGINT NOT NULL, stock JSON NOT NULL, PRIMARY KEY(account_id, outpost_id),
            FOREIGN KEY(account_id) REFERENCES user_account(id) ON DELETE CASCADE
        ) ENGINE=InnoDB');
    }

    /** Stores fall back to their unsupplied level and visits are forgotten. Receipts and the ledger stay. */
    public function down(Schema $schema): void
    {
        // A ship lying off has no town for the previous release to walk in.
        $this->addSql("UPDATE movement_actor SET town_walk = NULL WHERE JSON_CONTAINS_PATH(town_walk, 'one', '$.outpost')");
        $this->addSql('DROP TABLE outpost_sighting');
        $this->addSql('DROP TABLE outpost_stock');
    }
}
