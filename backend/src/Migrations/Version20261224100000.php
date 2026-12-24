<?php

declare(strict_types=1);

namespace App\Migrations;

use Doctrine\DBAL\Schema\Schema;
use Doctrine\Migrations\AbstractMigration;

final class Version20261224100000 extends AbstractMigration
{
    public function getDescription(): string
    {
        return 'Keep a captain\'s callings and traits, and the commission in hand beside the log';
    }

    public function isTransactional(): bool
    {
        return false;
    }

    public function up(Schema $schema): void
    {
        $this->addSql('ALTER TABLE captain ADD calling JSON DEFAULT NULL');
        $this->addSql('ALTER TABLE captain_log ADD work JSON DEFAULT NULL');
    }

    /**
     * Roll the code back first. The previous release runs with both columns in place and reads neither:
     * captains sail on without their traits, and a ship keeps a trait's bit in her plan, which it ignores,
     * until her load next changes. Its ledger audit does not know `calling` receipts and reports them.
     * Dropping the columns loses experience, traits, the patrons' regard and the commission in hand. Silver
     * stays, with its receipts, and so do the patrons written in the log.
     */
    public function down(Schema $schema): void
    {
        $this->addSql('ALTER TABLE captain_log DROP work');
        $this->addSql('ALTER TABLE captain DROP calling');
    }
}
