<?php

declare(strict_types=1);

namespace App\Migrations;

use Doctrine\DBAL\Schema\Schema;
use Doctrine\Migrations\AbstractMigration;

/**
 * Regional market events in the market moves feed (docs/economy.md#regional-market-events).
 * Additive: one nullable column keyed unique, so the cron writes each event's entry once. An
 * older release ignores the column and shows event entries with its generic wording. down()
 * drops the column; event entries stay and read as generic events.
 */
final class Version20261215210000 extends AbstractMigration
{
    public function getDescription(): string
    {
        return 'Key market moves feed entries by regional event';
    }

    public function up(Schema $schema): void
    {
        $this->addSql('ALTER TABLE market_move ADD event_key VARCHAR(96) DEFAULT NULL');
        $this->addSql('CREATE UNIQUE INDEX uniq_move_event ON market_move (event_key)');
    }

    public function down(Schema $schema): void
    {
        $this->addSql('DROP INDEX uniq_move_event ON market_move');
        $this->addSql('ALTER TABLE market_move DROP event_key');
    }
}
