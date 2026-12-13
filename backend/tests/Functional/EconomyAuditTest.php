<?php

declare(strict_types=1);

namespace App\Tests\Functional;

use App\Captain\CaptainService;
use App\Tests\Captains;
use App\Tests\Factory;
use Doctrine\DBAL\Connection;
use Symfony\Bundle\FrameworkBundle\Console\Application;
use Symfony\Bundle\FrameworkBundle\Test\KernelTestCase;
use Symfony\Component\Console\Tester\CommandTester;

final class EconomyAuditTest extends KernelTestCase
{
    public function testReportsNothingForAHealthyLedgerAndEachBrokenInvariant(): void
    {
        $kernel = self::bootKernel();
        /** @var CaptainService $captains */
        $captains = static::getContainer()->get(CaptainService::class);
        foreach (['Ada Hook', 'Ben Hook', 'Cy Hook'] as $name) {
            $captains->create(Factory::user(static::getContainer(), $name), Captains::LOOK);
        }
        $tester = new CommandTester((new Application($kernel))->find('app:economy:audit'));
        $tester->execute(['--batch' => 2]);
        $tester->assertCommandIsSuccessful();
        self::assertStringContainsString('0 problem(s)', $tester->getDisplay());

        /** @var Connection $db */
        $db = static::getContainer()->get('doctrine.dbal.default_connection');
        $ids = array_map('intval', $db->fetchFirstColumn('SELECT id FROM captain ORDER BY id'));
        $db->executeStatement('UPDATE captain SET purse_minor = purse_minor + 1 WHERE id = ?', [$ids[0]]);
        $db->executeStatement("INSERT INTO captain_cargo (captain_id, store, commodity_id, units) VALUES (?, 'hold', 'salt', 3)", [$ids[1]]);
        $db->executeStatement('UPDATE ledger_entry SET balance_after = balance_after + 5 WHERE captain_id = ?', [$ids[2]]);
        $db->executeStatement("UPDATE captain SET active_hull = 'galleon' WHERE id = ?", [$ids[2]]);

        $tester->execute(['--batch' => 2]);
        self::assertSame(1, $tester->getStatusCode());
        $out = $tester->getDisplay();
        self::assertStringContainsString(\sprintf('invariant 1: captain %d purse 30001, ledger sum 30000', $ids[0]), $out);
        self::assertStringContainsString(\sprintf('invariant 2: captain %d hold salt units 3, ledger sum 0', $ids[1]), $out);
        self::assertStringContainsString('invariant 8: ledger row', $out);
        self::assertStringContainsString(\sprintf('catalogue: captain %d sails unknown hull "galleon"', $ids[2]), $out);
        self::assertStringContainsString('4 problem(s)', $out);
    }
}
