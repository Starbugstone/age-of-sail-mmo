<?php

declare(strict_types=1);

namespace App\Tests\Integration;

use App\Migrations\Version20261217114110;
use App\Migrations\Version20261217230000;
use DAMA\DoctrineTestBundle\PHPUnit\SkipDatabaseRollback;
use Doctrine\DBAL\Connection;
use Doctrine\DBAL\Schema\Schema;
use Psr\Log\NullLogger;
use Symfony\Bundle\FrameworkBundle\Test\KernelTestCase;

#[SkipDatabaseRollback]
final class FleetStandingMigrationTest extends KernelTestCase
{
    public function testRollbackRemovesOnlyFleetStanding(): void
    {
        self::bootKernel();
        $db = static::getContainer()->get(Connection::class);
        $schema = $db->createSchemaManager();
        $tables = $schema->listTableNames();
        self::assertContains('fleet_standing', $tables);
        $down = new Version20261217114110($db, new NullLogger());
        $down->down(new Schema());
        try {
            foreach ($down->getSql() as $query) {
                $db->executeStatement($query->getStatement());
            }
            self::assertEqualsCanonicalizing(array_values(array_diff($tables, ['fleet_standing'])), $schema->listTableNames());
        } finally {
            if (!$schema->tablesExist(['fleet_standing'])) {
                foreach ([Version20261217114110::class, Version20261217230000::class] as $migration) {
                    $up = new $migration($db, new NullLogger());
                    $up->up(new Schema());
                    foreach ($up->getSql() as $query) {
                        $db->executeStatement($query->getStatement());
                    }
                }
            }
        }
        self::assertEqualsCanonicalizing($tables, $schema->listTableNames());
    }
}
