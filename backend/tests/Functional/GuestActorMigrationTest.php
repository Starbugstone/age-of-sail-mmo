<?php

declare(strict_types=1);

namespace App\Tests\Functional;

use Symfony\Bundle\FrameworkBundle\Test\KernelTestCase;

/**
 * Runs the guest-actor migration down, up, down and up in console processes. movement_voyage
 * (Version20261213213000) keys on the surrogate id this migration adds, so it goes down first
 * along with duel and encounter_participant, which also key on the ship id. The DDL and the
 * checks run on those processes' own connections, so the test transaction of this process
 * (DAMA) never opens movement_actor and holds no metadata lock on it.
 */
final class GuestActorMigrationTest extends KernelTestCase
{
    private const VERSION = 'App\\Migrations\\Version20261213200000';
    private const PATROLS = 'App\\Migrations\\Version20261220151500';
    private const DUELS = 'App\\Migrations\\Version20261220110940';
    private const ENCOUNTERS = 'App\\Migrations\\Version20261220074200';
    private const VOYAGES = 'App\\Migrations\\Version20261213213000';
    /** Several captains per account replace the unique user_id index this migration adds. */
    private const CAPTAINS = 'App\\Migrations\\Version20261214170000';
    private const SAFETY = 'App\\Migrations\\Version20261217201500';
    private const REFITS = 'App\\Migrations\\Version20261215120000';
    private const OFFICERS = 'App\\Migrations\\Version20261223140000';

    public function testMigrationGoesUpDownAndUpAgain(): void
    {
        self::bootKernel();
        self::assertStringContainsString('guest_key', $this->sql("SHOW COLUMNS FROM movement_actor LIKE 'guest_key'"), 'The test schema is migrated.');

        try {
            $this->console('doctrine:migrations:execute', self::OFFICERS, '--down');
            $this->console('doctrine:migrations:execute', self::PATROLS, '--down');
            $this->console('doctrine:migrations:execute', self::DUELS, '--down');
            $this->console('doctrine:migrations:execute', self::ENCOUNTERS, '--down');
            $this->console('doctrine:migrations:execute', self::SAFETY, '--down');
            $this->console('doctrine:migrations:execute', self::REFITS, '--down');
            $this->console('doctrine:migrations:execute', self::CAPTAINS, '--down');
            $this->console('doctrine:migrations:execute', self::VOYAGES, '--down');
            $this->console('doctrine:migrations:execute', self::VERSION, '--down');
            self::assertStringNotContainsString('guest_key', $this->sql("SHOW COLUMNS FROM movement_actor LIKE 'guest_key'"), 'down() drops the guest columns.');
            self::assertStringContainsString('user_id', $this->sql("SHOW KEYS FROM movement_actor WHERE Key_name = 'PRIMARY'"), 'down() restores user_id as the primary key.');
        } finally {
            $this->console('doctrine:migrations:execute', self::VERSION, '--up');
            $this->console('doctrine:migrations:execute', self::VOYAGES, '--up');
            $this->console('doctrine:migrations:execute', self::CAPTAINS, '--up');
            $this->console('doctrine:migrations:execute', self::REFITS, '--up');
            $this->console('doctrine:migrations:execute', self::SAFETY, '--up');
            $this->console('doctrine:migrations:execute', self::ENCOUNTERS, '--up');
            $this->console('doctrine:migrations:execute', self::DUELS, '--up');
            $this->console('doctrine:migrations:execute', self::PATROLS, '--up');
            $this->console('doctrine:migrations:execute', self::OFFICERS, '--up');
        }
        self::assertStringContainsString('YES', $this->sql("SHOW COLUMNS FROM duel LIKE 'defender_id'"));
        self::assertStringContainsString('guest_key', $this->sql("SHOW COLUMNS FROM movement_actor LIKE 'guest_key'"));
        $primary = $this->sql("SHOW KEYS FROM movement_actor WHERE Key_name = 'PRIMARY'");
        self::assertStringContainsString(' id ', str_replace('|', ' ', $primary), 'up() makes the surrogate id the primary key.');
        self::assertStringContainsString('chk_movement_actor_owner', $this->sql("SELECT CONSTRAINT_NAME FROM information_schema.CHECK_CONSTRAINTS WHERE TABLE_NAME = 'movement_actor'"));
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
