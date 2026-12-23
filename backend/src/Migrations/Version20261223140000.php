<?php

declare(strict_types=1);

namespace App\Migrations;

use Doctrine\DBAL\Schema\Schema;
use Doctrine\Migrations\AbstractMigration;

final class Version20261223140000 extends AbstractMigration
{
    public function getDescription(): string
    {
        return 'Keep each captain\'s officers, and make room in movement flags for the ones who work the ship';
    }

    public function isTransactional(): bool
    {
        return false;
    }

    /** Additive: the previous release ignores the column and reads only the refit bits it knows. */
    public function up(Schema $schema): void
    {
        $this->addSql('ALTER TABLE captain ADD company JSON DEFAULT NULL');
        $this->addSql('ALTER TABLE movement_actor MODIFY refits INT UNSIGNED DEFAULT 0 NOT NULL');
        $this->addSql('ALTER TABLE movement_voyage MODIFY refits INT UNSIGNED DEFAULT 0 NOT NULL');
    }

    /** Officers go ashore for good. Silver already paid to them stays in the ledger. */
    public function down(Schema $schema): void
    {
        $this->addSql('UPDATE movement_actor SET refits = refits & 1023');
        $this->addSql('UPDATE movement_voyage SET refits = refits & 1023');
        $this->addSql('ALTER TABLE movement_actor MODIFY refits SMALLINT UNSIGNED DEFAULT 0 NOT NULL');
        $this->addSql('ALTER TABLE movement_voyage MODIFY refits SMALLINT UNSIGNED DEFAULT 0 NOT NULL');
        $this->addSql('ALTER TABLE captain DROP company');
    }
}
