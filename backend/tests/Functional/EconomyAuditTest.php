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
        self::assertStringContainsString('invariant 7: ledger row', $out);
        self::assertStringContainsString(\sprintf('catalogue: captain %d sails unknown hull "galleon"', $ids[2]), $out);
        self::assertStringContainsString('4 problem(s)', $out);
    }

    public function testReportsBrokenReceiptInvariantsThreeToFive(): void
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
        // A healthy market buy: 5 grain for 932 at Venice.
        $buy = $receipt('market', ['settlementId' => 'gn-3164603', 'commodity' => 'grain', 'side' => 'buy', 'units' => 5, 'total' => 932]);
        $line($buy, 'purse', 'silver', -932, 29068, 'market:gn-3164603');
        $line($buy, 'hold', 'grain', 5, 5, 'market:gn-3164603');
        // Short-changed: the sale pays out more silver than its total.
        $sale = $receipt('market', ['settlementId' => 'gn-3164603', 'commodity' => 'grain', 'side' => 'sell', 'units' => 5, 'total' => 840]);
        $line($sale, 'purse', 'silver', 900, 29968, 'market:gn-3164603');
        $line($sale, 'hold', 'grain', -5, 0, 'market:gn-3164603');
        // An island-lab trade: no endpoint writes these any more, so its silver has no source.
        $line($receipt('trade', ['side' => 'sell', 'settlementId' => 'velastra', 'commodityId' => 'olive-oil', 'quantity' => 1, 'unitPriceMinor' => 160]), 'purse', 'silver', 160, 30128, 'market:velastra');
        $db->executeStatement("INSERT INTO captain_ship_item (captain_id, item_id, price_paid_minor, acquired_at) VALUES (?, 'sweeps', 5500, '2026-12-13 10:00:00')", [$id]);
        $line($receipt('create', []), 'purse', 'silver', 100, 30228, 'gift');

        $tester = new CommandTester((new Application($kernel))->find('app:economy:audit'));
        $tester->execute([]);
        self::assertSame(1, $tester->getStatusCode());
        $out = $tester->getDisplay();
        self::assertStringNotContainsString('market receipt '.$buy.' ', $out, 'A balanced market order passes.');
        self::assertStringContainsString('invariant 3: captain '.$id.' market receipt '.$sale.' purse 900, hold -5, for sell 5 for 840', $out);
        self::assertStringContainsString('invariant 4: captain '.$id.' owns 2 item(s) paid 5500', $out);
        self::assertStringContainsString('via "market:velastra" in a trade receipt', $out);
        self::assertStringContainsString('via "gift" in a create receipt', $out);
        self::assertSame(2, substr_count($out, 'invariant 5: captain '.$id.' ledger row'), 'Only the trade line and the gift have no source.');
    }
}
