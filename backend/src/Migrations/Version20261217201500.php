<?php

declare(strict_types=1);

namespace App\Migrations;

use Doctrine\DBAL\Schema\Schema;
use Doctrine\Migrations\AbstractMigration;

final class Version20261217201500 extends AbstractMigration
{
    public function getDescription(): string
    {
        return 'Remember offline voyage safety at lease expiry';
    }

    public function isTransactional(): bool
    {
        return false;
    }

    public function up(Schema $schema): void
    {
        $this->addSql('ALTER TABLE movement_voyage ADD offline_refusal VARCHAR(32) DEFAULT NULL, ADD last_challenge_ms BIGINT DEFAULT NULL');
    }

    public function down(Schema $schema): void
    {
        $this->addSql('ALTER TABLE movement_voyage DROP offline_refusal, DROP last_challenge_ms');
    }
}
