<?php

declare(strict_types=1);

namespace App\Migrations;

use Doctrine\DBAL\Schema\Schema;
use Doctrine\Migrations\AbstractMigration;

final class Version20261215130000 extends AbstractMigration
{
    public function getDescription(): string
    {
        return 'Read the most recent faction receipt for one captain without scanning trade history';
    }

    public function isTransactional(): bool
    {
        return false;
    }

    public function up(Schema $schema): void
    {
        $this->addSql('CREATE INDEX IF NOT EXISTS idx_receipt_kind_recent ON action_receipt (captain_id, command, id)');
    }

    public function down(Schema $schema): void
    {
        $this->addSql('DROP INDEX IF EXISTS idx_receipt_kind_recent ON action_receipt');
    }
}
