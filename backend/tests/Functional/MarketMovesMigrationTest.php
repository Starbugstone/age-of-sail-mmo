<?php

declare(strict_types=1);

namespace App\Tests\Functional;

use Doctrine\DBAL\Connection;
use Symfony\Bundle\FrameworkBundle\Test\KernelTestCase;

/**
 * Runs the market moves migration down and up again in a console process. The DDL runs on that
 * process's own connection, so the test transaction of this process (DAMA) stays open; this
 * test must not touch market_move, captain or user_account rows, or the DDL would wait on
 * their metadata lock.
 */
final class MarketMovesMigrationTest extends KernelTestCase
{
    private const VERSION = 'App\\Migrations\\Version20261215190000';
    /** Regional events key their feed entries (#31): it sits on market_move, so it goes down first and up last. */
    private const EVENTS = 'App\\Migrations\\Version20261215210000';

    public function testMigrationGoesDownAndUpAgain(): void
    {
        self::bootKernel();
        self::assertTrue($this->tableExists(), 'The test schema is migrated.');

        self::assertTrue($this->columnExists('market_move', 'event_key'));
        try {
            $this->console('doctrine:migrations:execute', self::EVENTS, '--down');
            self::assertFalse($this->columnExists('market_move', 'event_key'), 'The events down() drops only its column.');
            self::assertTrue($this->tableExists());
            $this->console('doctrine:migrations:execute', self::VERSION, '--down');
            self::assertFalse($this->tableExists(), 'down() drops market_move.');
            self::assertTrue($this->tableExists('user_account'), 'down() leaves the other tables.');
            self::assertFalse($this->columnExists('user_account', 'market_name_hidden'));
            self::assertFalse($this->columnExists('captain', 'watched_goods'));
        } finally {
            $this->console('doctrine:migrations:execute', self::VERSION, '--up');
            $this->console('doctrine:migrations:execute', self::EVENTS, '--up');
        }
        self::assertTrue($this->columnExists('market_move', 'event_key'));
        self::assertTrue($this->tableExists(), 'up() creates market_move again.');
        self::assertTrue($this->columnExists('captain', 'market_moves_seen_id'));
        $this->console('doctrine:migrations:up-to-date');
    }

    /** SHOW TABLES reads the data dictionary without opening the table, so it takes no metadata lock. */
    private function tableExists(string $table = 'market_move'): bool
    {
        /** @var Connection $db */
        $db = self::getContainer()->get('doctrine.dbal.default_connection');

        return false !== $db->fetchOne('SHOW TABLES LIKE '.$db->quote($table));
    }

    private function columnExists(string $table, string $column): bool
    {
        /** @var Connection $db */
        $db = self::getContainer()->get('doctrine.dbal.default_connection');

        return false !== $db->fetchOne('SELECT 1 FROM information_schema.columns WHERE table_schema = DATABASE() AND table_name = ? AND column_name = ?', [$table, $column]);
    }

    private function console(string ...$args): void
    {
        $command = 'APP_ENV=test php '.escapeshellarg(\dirname(__DIR__, 2).'/bin/console').' --no-interaction';
        foreach ($args as $arg) {
            $command .= ' '.escapeshellarg($arg);
        }
        exec($command.' 2>&1', $output, $status);
        self::assertSame(0, $status, implode("\n", $output));
    }
}
