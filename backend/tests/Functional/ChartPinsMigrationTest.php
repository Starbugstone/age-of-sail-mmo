<?php

declare(strict_types=1);

namespace App\Tests\Functional;

use Doctrine\DBAL\Connection;
use Symfony\Bundle\FrameworkBundle\Test\KernelTestCase;

/**
 * Runs the chart pins migration down and up again in a console process. The DDL runs on that
 * process's own connection, so the test transaction of this process (DAMA) stays open; this test
 * must not touch captain_chart_pin or captain rows, or the DDL would wait on their metadata lock.
 */
final class ChartPinsMigrationTest extends KernelTestCase
{
    private const VERSION = 'App\\Migrations\\Version20261216100000';

    public function testMigrationGoesDownAndUpAgain(): void
    {
        self::bootKernel();
        self::assertTrue($this->tableExists('captain_chart_pin'), 'The test schema is migrated.');
        try {
            $this->console('doctrine:migrations:execute', self::VERSION, '--down');
            self::assertFalse($this->tableExists('captain_chart_pin'), 'down() drops the pins.');
            self::assertTrue($this->tableExists('captain'), 'down() leaves the captains.');
        } finally {
            $this->console('doctrine:migrations:execute', self::VERSION, '--up');
        }
        self::assertTrue($this->tableExists('captain_chart_pin'), 'up() creates the table again.');
        $this->console('doctrine:migrations:up-to-date');
    }

    /** SHOW TABLES reads the data dictionary without opening the table, so it takes no metadata lock. */
    private function tableExists(string $table): bool
    {
        /** @var Connection $db */
        $db = self::getContainer()->get('doctrine.dbal.default_connection');

        return false !== $db->fetchOne('SHOW TABLES LIKE '.$db->quote($table));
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
