<?php

declare(strict_types=1);

namespace App\Migrations;

use Doctrine\DBAL\Schema\Schema;
use Doctrine\Migrations\AbstractMigration;

/**
 * The map average is now balanced between the towns that sell a good cheap and the towns that pay
 * dear (docs/economy.md#map-average-and-clues). The recorded map averages (settlement `*`) used the
 * plain mean over towns, so they are dropped: kept, every regional good's chart would show a fall
 * of 20 to 30% at the deploy that no town's price made. The chart starts again from the default
 * average and the next samples. No schema change; town rows, receipts and stock are untouched.
 * down() restores nothing: an older release records its own average from its next sample.
 */
final class Version20261216120000 extends AbstractMigration
{
    public function getDescription(): string
    {
        return 'Drop the recorded map averages of the price history, which change definition';
    }

    public function up(Schema $schema): void
    {
        $this->addSql("DELETE FROM market_history WHERE settlement_id = '*'");
        $this->addSql("DELETE FROM market_history_last WHERE settlement_id = '*'");
    }

    public function down(Schema $schema): void
    {
        $this->addSql("DELETE FROM market_history WHERE settlement_id = '*'");
        $this->addSql("DELETE FROM market_history_last WHERE settlement_id = '*'");
    }
}
