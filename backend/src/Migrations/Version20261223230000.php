<?php

declare(strict_types=1);

namespace App\Migrations;

use Doctrine\DBAL\Schema\Schema;
use Doctrine\Migrations\AbstractMigration;

final class Version20261223230000 extends AbstractMigration
{
    public function getDescription(): string
    {
        return 'Keep what captains bring to a town in trouble: the shared goal and each fleet\'s part';
    }

    public function isTransactional(): bool
    {
        return false;
    }

    public function up(Schema $schema): void
    {
        $this->addSql('CREATE TABLE town_crisis (
            cycle INT UNSIGNED NOT NULL, port_id VARCHAR(32) NOT NULL, kind VARCHAR(24) NOT NULL,
            goal INT UNSIGNED NOT NULL, delivered INT UNSIGNED NOT NULL DEFAULT 0,
            fleets INT UNSIGNED NOT NULL DEFAULT 0, met_tick INT UNSIGNED DEFAULT NULL,
            after_receipt BIGINT UNSIGNED NOT NULL,
            PRIMARY KEY(cycle)
        ) ENGINE=InnoDB');
        $this->addSql('CREATE TABLE town_crisis_help (
            cycle INT UNSIGNED NOT NULL, user_id INT UNSIGNED NOT NULL, units INT UNSIGNED NOT NULL,
            PRIMARY KEY(cycle, user_id), INDEX IDX_2D8F9140A76ED395(user_id),
            FOREIGN KEY(cycle) REFERENCES town_crisis(cycle) ON DELETE CASCADE,
            FOREIGN KEY(user_id) REFERENCES user_account(id) ON DELETE CASCADE
        ) ENGINE=InnoDB');
    }

    /**
     * Roll the code back first. The previous release reads neither table and trades on at calm prices;
     * a sale's receipt keeps a `crisis` number that it ignores, and a captain keeps the thanks in the
     * stories, which it skips as an unknown page. Dropping the tables loses the counts and the outcome
     * of the crisis under way, nothing of silver, cargo or stock.
     * Made again in the same crisis, the count starts at nothing, and `after_receipt` tells the audit
     * which sales it can hold.
     */
    public function down(Schema $schema): void
    {
        $this->addSql('DROP TABLE town_crisis_help');
        $this->addSql('DROP TABLE town_crisis');
    }
}
