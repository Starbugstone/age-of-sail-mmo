<?php

declare(strict_types=1);

namespace App\Tests\Integration;

use App\Migrations\Version20261217190000;
use DAMA\DoctrineTestBundle\PHPUnit\SkipDatabaseRollback;
use Doctrine\DBAL\Connection;
use Doctrine\DBAL\Schema\Schema;
use Psr\Log\NullLogger;
use Symfony\Bundle\FrameworkBundle\Test\KernelTestCase;

#[SkipDatabaseRollback]
final class FleetBankMigrationTest extends KernelTestCase
{
    public function testRollbackRemovesOnlyFleetBank(): void
    {
        self::bootKernel();
        $db = static::getContainer()->get(Connection::class);
        $schema = $db->createSchemaManager();
        $tables = $schema->listTableNames();
        self::assertContains('fleet_bank', $tables);
        $down = new Version20261217190000($db, new NullLogger());
        $down->down(new Schema());
        try {
            foreach ($down->getSql() as $query) {
                $db->executeStatement($query->getStatement());
            }
            self::assertEqualsCanonicalizing(array_values(array_diff($tables, ['fleet_bank', 'fleet_bank_entry'])), $schema->listTableNames());
        } finally {
            if (!$schema->tablesExist(['fleet_bank', 'fleet_bank_entry'])) {
                $up = new Version20261217190000($db, new NullLogger());
                $up->up(new Schema());
                foreach ($up->getSql() as $query) {
                    $db->executeStatement($query->getStatement());
                }
            }
        }
        self::assertEqualsCanonicalizing($tables, $schema->listTableNames());
    }
}
