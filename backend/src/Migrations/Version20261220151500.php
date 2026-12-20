<?php

declare(strict_types=1);

namespace App\Migrations;

use Doctrine\DBAL\Schema\Schema;
use Doctrine\Migrations\AbstractMigration;

final class Version20261220151500 extends AbstractMigration
{
    public function getDescription(): string
    {
        return 'Allow a scheduled NPC defender without a second player movement row';
    }

    public function isTransactional(): bool
    {
        return false;
    }

    public function up(Schema $schema): void
    {
        $this->addSql('ALTER TABLE duel MODIFY defender_id INT UNSIGNED DEFAULT NULL');
    }

    public function down(Schema $schema): void
    {
        $this->addSql('UPDATE movement_actor a JOIN duel d ON d.id = a.duel_id SET a.duel_id = NULL WHERE d.defender_id IS NULL');
        $this->addSql('DELETE FROM duel WHERE defender_id IS NULL');
        $this->addSql('ALTER TABLE duel MODIFY defender_id INT UNSIGNED NOT NULL');
    }
}
