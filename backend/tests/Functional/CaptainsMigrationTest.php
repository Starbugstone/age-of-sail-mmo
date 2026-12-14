<?php

declare(strict_types=1);

namespace App\Tests\Functional;

use Symfony\Bundle\FrameworkBundle\Test\KernelTestCase;

/**
 * Runs the several-captains migration down and up in console processes (their own connections,
 * so the DAMA test transaction of this process holds no metadata lock on the tables). The test
 * schema has no account with several captains, so down() may run.
 */
final class CaptainsMigrationTest extends KernelTestCase
{
    private const VERSION = 'App\\Migrations\\Version20261214170000';

    public function testMigrationGoesDownAndUpAgain(): void
    {
        self::bootKernel();
        self::assertStringContainsString('captain_id', $this->sql("SHOW COLUMNS FROM movement_actor LIKE 'captain_id'"), 'The test schema is migrated.');

        try {
            $this->console('doctrine:migrations:execute', self::VERSION, '--down');
            self::assertStringNotContainsString('captain_id', $this->sql("SHOW COLUMNS FROM movement_actor LIKE 'captain_id'"), 'down() drops the ship owner column.');
            self::assertStringContainsString('uniq_captain_user', $this->sql("SHOW KEYS FROM captain WHERE Key_name = 'uniq_captain_user'"), 'down() restores one captain per account.');
            self::assertStringContainsString('uniq_movement_user', $this->sql("SHOW KEYS FROM movement_actor WHERE Key_name = 'uniq_movement_user'"), 'down() restores one ship per account.');
        } finally {
            $this->console('doctrine:migrations:execute', self::VERSION, '--up');
        }
        self::assertStringContainsString('uniq_movement_captain', $this->sql("SHOW KEYS FROM movement_actor WHERE Key_name = 'uniq_movement_captain'"));
        self::assertStringNotContainsString('uniq_captain_user', $this->sql("SHOW KEYS FROM captain WHERE Key_name = 'uniq_captain_user'"));
        self::assertStringContainsString('active_captain_id', $this->sql("SHOW COLUMNS FROM user_account LIKE 'active_captain_id'"));
        $this->console('doctrine:migrations:up-to-date');
    }

    private function sql(string $sql): string
    {
        return $this->console('dbal:run-sql', '--force-fetch', $sql);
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
