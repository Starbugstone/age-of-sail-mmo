<?php

declare(strict_types=1);

namespace App\Migrations;

use Doctrine\DBAL\Schema\Schema;
use Doctrine\Migrations\AbstractMigration;

final class Version20261217114110 extends AbstractMigration
{
    public function getDescription(): string
    {
        return 'Share faction standing across the captains of an account';
    }

    public function isTransactional(): bool
    {
        return false;
    }

    public function up(Schema $schema): void
    {
        $this->addSql('CREATE TABLE fleet_standing (reputation INT NOT NULL, paid INT NOT NULL, signal_sequence INT NOT NULL, applied_at_ms BIGINT NOT NULL, recent JSON NOT NULL, user_id INT UNSIGNED NOT NULL, PRIMARY KEY (user_id), CONSTRAINT FK_F66E016BA76ED395 FOREIGN KEY (user_id) REFERENCES user_account (id) ON DELETE CASCADE) DEFAULT CHARACTER SET utf8mb4');
    }

    public function down(Schema $schema): void
    {
        $this->addSql('DROP TABLE fleet_standing');
    }
}
