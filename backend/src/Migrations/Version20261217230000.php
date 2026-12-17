<?php

declare(strict_types=1);

namespace App\Migrations;

use Doctrine\DBAL\Schema\Schema;
use Doctrine\Migrations\AbstractMigration;

final class Version20261217230000 extends AbstractMigration
{
    public function isTransactional(): bool
    {
        return false;
    }

    public function up(Schema $schema): void
    {
        $this->addSql('ALTER TABLE fleet_standing ADD note_recipient INT UNSIGNED DEFAULT NULL, ADD note_offer JSON DEFAULT NULL, ADD note_counts JSON DEFAULT NULL, ADD INDEX note_inbox (note_recipient)');
    }

    public function down(Schema $schema): void
    {
        $this->addSql('ALTER TABLE fleet_standing DROP INDEX note_inbox, DROP note_recipient, DROP note_offer, DROP note_counts');
    }
}
