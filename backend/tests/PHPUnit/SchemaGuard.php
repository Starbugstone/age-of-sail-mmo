<?php

declare(strict_types=1);

namespace App\Tests\PHPUnit;

use Doctrine\DBAL\Connection;
use Doctrine\DBAL\DriverManager;
use Doctrine\DBAL\Tools\DsnParser;
use PHPUnit\Event\TestSuite\Finished;
use PHPUnit\Event\TestSuite\FinishedSubscriber;
use PHPUnit\Event\TestSuite\Started;
use PHPUnit\Event\TestSuite\StartedSubscriber;
use PHPUnit\Event\TestSuite\TestSuite;
use PHPUnit\Runner\Extension\Extension;
use PHPUnit\Runner\Extension\Facade;
use PHPUnit\Runner\Extension\ParameterCollection;
use PHPUnit\TextUI\Configuration\Configuration;

/**
 * Names the test class that leaves the test database with another schema than it found. A test that
 * replays an old migration must also replay every later one on the same tables. Forgetting that
 * breaks other tests, often only in the next run.
 *
 * An error thrown here becomes a PHPUnit warning, and phpunit.dist.xml fails the run on warnings.
 */
final class SchemaGuard implements Extension
{
    /** @var array<string, string>|null */
    private ?array $schema = null;
    private ?Connection $db = null;

    public function bootstrap(Configuration $configuration, Facade $facade, ParameterCollection $parameters): void
    {
        $facade->registerSubscribers(
            new class($this) implements StartedSubscriber {
                public function __construct(private readonly SchemaGuard $guard)
                {
                }

                public function notify(Started $event): void
                {
                    $this->guard->before($event->testSuite());
                }
            },
            new class($this) implements FinishedSubscriber {
                public function __construct(private readonly SchemaGuard $guard)
                {
                }

                public function notify(Finished $event): void
                {
                    $this->guard->after($event->testSuite());
                }
            },
        );
    }

    public function before(TestSuite $suite): void
    {
        if (self::usesDatabase($suite)) {
            $this->schema ??= $this->read();
        }
    }

    public function after(TestSuite $suite): void
    {
        if (null === $this->schema || !self::usesDatabase($suite)) {
            return;
        }
        $found = $this->schema;
        $this->schema = $this->read();
        $changes = self::changes($found, $this->schema);
        if ([] !== $changes) {
            throw new \RuntimeException($suite->name()." left the test database with another schema:\n  ".implode("\n  ", $changes)."\nAfter replaying a migration, replay every later one that changes the same tables. Then rebuild the test database (APP_ENV=test): doctrine:database:drop --force, doctrine:database:create, doctrine:migrations:migrate.");
        }
    }

    /**
     * @param array<string, string> $before
     * @param array<string, string> $after
     *
     * @return list<string>
     */
    private static function changes(array $before, array $after): array
    {
        $changes = [];
        foreach ($before + $after as $name => $_) {
            $was = $before[$name] ?? 'missing';
            $is = $after[$name] ?? 'missing';
            if ($was !== $is) {
                $changes[] = "$name: $was -> $is";
            }
        }

        return $changes;
    }

    private static function usesDatabase(TestSuite $suite): bool
    {
        return $suite->isForTestClass() && !str_starts_with($suite->name(), 'App\\Tests\\Unit\\');
    }

    /**
     * Read on a connection of its own, outside the transaction that wraps each test.
     *
     * @return array<string, string>
     */
    private function read(): array
    {
        $this->db ??= self::connect();
        $columns = $this->db->fetchAllKeyValue("SELECT CONCAT(table_name, '.', column_name), CONCAT_WS(' ', column_type, IF(is_nullable = 'YES', 'null', 'not null'), CONCAT('default ', column_default), NULLIF(extra, '')) FROM information_schema.columns WHERE table_schema = DATABASE() ORDER BY 1");
        $keys = $this->db->fetchAllKeyValue("SELECT CONCAT(table_name, ' key ', index_name), CONCAT(IF(MAX(non_unique), 'on ', 'unique on '), GROUP_CONCAT(column_name ORDER BY seq_in_index)) FROM information_schema.statistics WHERE table_schema = DATABASE() GROUP BY table_name, index_name ORDER BY 1");
        $references = $this->db->fetchAllKeyValue("SELECT CONCAT(table_name, ' foreign key ', constraint_name), CONCAT('to ', referenced_table_name, ' on delete ', delete_rule) FROM information_schema.referential_constraints WHERE constraint_schema = DATABASE() ORDER BY 1");
        $checks = $this->db->fetchAllKeyValue("SELECT CONCAT(table_name, ' check ', constraint_name), check_clause FROM information_schema.check_constraints WHERE constraint_schema = DATABASE() ORDER BY 1");

        /** @var array<string, string> $schema */
        $schema = $columns + $keys + $references + $checks;

        return $schema;
    }

    private static function connect(): Connection
    {
        $url = $_SERVER['DATABASE_URL'] ?? $_ENV['DATABASE_URL'] ?? null;
        if (!\is_string($url)) {
            throw new \LogicException('DATABASE_URL is not set.');
        }
        $params = (new DsnParser(['mysql' => 'pdo_mysql']))->parse($url);
        // The same name as in config/packages/doctrine.yaml (when@test).
        $params['dbname'] = ($params['dbname'] ?? '').'_test'.(getenv('TEST_TOKEN') ?: '');

        return DriverManager::getConnection($params);
    }
}
