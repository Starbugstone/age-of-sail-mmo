<?php

declare(strict_types=1);

namespace App\Tests\Functional;

use Doctrine\DBAL\Connection;
use Symfony\Bundle\FrameworkBundle\Test\KernelTestCase;

/**
 * Runs the offline-voyage migration down and up again in console processes, so the test
 * transaction of this process (DAMA) holds no metadata lock on movement_voyage.
 */
final class VoyageMigrationTest extends KernelTestCase
{
    private const VERSION = 'App\\Migrations\\Version20261213213000';
    private const SAFETY = 'App\\Migrations\\Version20261217201500';
    private const REFITS = 'App\\Migrations\\Version20261215120000';
    private const OFFICERS = 'App\\Migrations\\Version20261223140000';

    public function testMigrationGoesDownAndUpAgain(): void
    {
        self::bootKernel();
        self::assertTrue($this->tableExists(), 'The test schema is migrated.');

        try {
            $this->console('doctrine:migrations:execute', self::OFFICERS, '--down');
            $this->console('doctrine:migrations:execute', self::SAFETY, '--down');
            $this->console('doctrine:migrations:execute', self::REFITS, '--down');
            self::assertStringNotContainsString('refits', $this->console('dbal:run-sql', '--force-fetch', "SHOW COLUMNS FROM movement_actor LIKE 'refits'"));
            $this->console('doctrine:migrations:execute', self::VERSION, '--down');
            self::assertFalse($this->tableExists(), 'down() drops movement_voyage.');
            self::assertTrue($this->tableExists('movement_actor'), 'down() leaves movement_actor.');
        } finally {
            $this->console('doctrine:migrations:execute', self::VERSION, '--up');
            $this->console('doctrine:migrations:execute', self::REFITS, '--up');
            $this->console('doctrine:migrations:execute', self::SAFETY, '--up');
            $this->console('doctrine:migrations:execute', self::OFFICERS, '--up');
        }
        self::assertTrue($this->tableExists(), 'up() creates movement_voyage again.');
        foreach (['movement_actor', 'movement_voyage'] as $table) {
            self::assertMatchesRegularExpression('/refits\s.*\bint\S* unsigned/', $this->console('dbal:run-sql', '--force-fetch', "SHOW COLUMNS FROM $table LIKE 'refits'"), 'Wide enough for the officers at work.');
        }
        self::assertStringContainsString('movement_actor', $this->console('dbal:run-sql', '--force-fetch', "SELECT REFERENCED_TABLE_NAME FROM information_schema.KEY_COLUMN_USAGE WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'movement_voyage' AND COLUMN_NAME = 'actor_id' AND REFERENCED_TABLE_NAME IS NOT NULL"), 'Voyages key on the movement actor id.');
        $this->console('doctrine:migrations:up-to-date');
    }

    /** SHOW TABLES reads the data dictionary without opening the table, so it takes no metadata lock. */
    private function tableExists(string $table = 'movement_voyage'): bool
    {
        /** @var Connection $db */
        $db = self::getContainer()->get('doctrine.dbal.default_connection');

        return false !== $db->fetchOne('SHOW TABLES LIKE '.$db->quote($table));
    }

    private function console(string ...$args): string
    {
        $command = 'APP_ENV=test php '.escapeshellarg(\dirname(__DIR__, 2).'/bin/console').' --no-interaction';
        foreach ($args as $arg) {
            $command .= ' '.escapeshellarg($arg);
        }
        exec($command.' 2>&1', $output, $status);
        self::assertSame(0, $status, implode("\n", $output));

        return implode("\n", $output);
    }
}
