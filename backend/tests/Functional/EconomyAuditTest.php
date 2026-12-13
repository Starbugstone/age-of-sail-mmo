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

    public function testReportsBrokenReceiptInvariantsThreeToSix(): void
    {
        $kernel = self::bootKernel();
        /** @var CaptainService $captains */
        $captains = static::getContainer()->get(CaptainService::class);
        $captains->create(Factory::user(static::getContainer(), 'Dee Hook'), Captains::LOOK);
        /** @var Connection $db */
        $db = static::getContainer()->get('doctrine.dbal.default_connection');
        $id = (int) $db->fetchOne('SELECT id FROM captain');
        $receipt = static function (string $command, array $response) use ($db, $id): int {
            $db->executeStatement(
                "INSERT INTO action_receipt (captain_id, command_id, command, request_hash, response, revision_after, created_at) VALUES (?, ?, ?, ?, ?, 1, '2026-12-13 10:00:00')",
                [$id, bin2hex(random_bytes(8)), $command, random_bytes(32), json_encode($response, \JSON_THROW_ON_ERROR)],
            );

            return (int) $db->lastInsertId();
        };
        $line = static function (int $receiptId, string $account, string $asset, int $delta, int $after, string $counterparty) use ($db, $id): void {
            $db->executeStatement(
                "INSERT INTO ledger_entry (captain_id, receipt_id, account, asset, delta, balance_after, counterparty, occurred_at) VALUES (?, ?, ?, ?, ?, ?, ?, '2026-12-13 10:00:00')",
                [$id, $receiptId, $account, $asset, $delta, $after, $counterparty],
            );
        };
        $line($receipt('transfer', ['commodityId' => 'salt', 'quantity' => 3]), 'entrepot', 'salt', 3, 3, 'store:transfer');
        $line($receipt('trade', ['side' => 'buy', 'settlementId' => 'velastra', 'commodityId' => 'olive-oil', 'quantity' => 2, 'unitPriceMinor' => 180]), 'hold', 'olive-oil', 2, 2, 'market:velastra');
        $receipt('yard', ['itemId' => 'sweeps', 'purchased' => true, 'pricePaidMinor' => 5500]);
        $line($receipt('create', []), 'purse', 'silver', 100, 30100, 'gift');

        $tester = new CommandTester((new Application($kernel))->find('app:economy:audit'));
        $tester->execute([]);
        self::assertSame(1, $tester->getStatusCode());
        $out = $tester->getDisplay();
        self::assertStringContainsString('invariant 3: captain '.$id.' transfer receipt', $out);
        self::assertStringContainsString('invariant 4: captain '.$id.' trade receipt', $out);
        self::assertStringContainsString('invariant 5: captain '.$id.' yard receipt', $out);
        self::assertStringContainsString('owns 1 item(s) for 1 purchase(s)', $out);
        self::assertStringContainsString('invariant 6: captain '.$id.' ledger row', $out);
        self::assertStringContainsString('via "gift"', $out);
    }
}
