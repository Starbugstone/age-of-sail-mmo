<?php

declare(strict_types=1);

namespace App\Tests\Functional;

use App\Economy\LedgerAudit;
use App\Market\MarketRules;
use App\Market\PortMarket;
use App\Movement\Shipping;
use Symfony\Component\Clock\Test\ClockSensitiveTrait;

/**
 * NPC merchant calls as real stock (docs/economy.md#merchant-supply), through the stream building,
 * the projection, the board and the locked order.
 */
final class MerchantStockTest extends WebCase
{
    use ClockSensitiveTrait;

    private const VENICE = '/api/v1/markets/gn-3164603';

    private function market(): PortMarket
    {
        return static::getContainer()->get(PortMarket::class);
    }

    private function rules(): MarketRules
    {
        return static::getContainer()->get(MarketRules::class);
    }

    /** @return array<string, int> */
    private function stocks(): array
    {
        return array_map(static fn (array $l): int => $l['stock'], $this->market()->listings('gn-3164603', 1));
    }

    private function join(): void
    {
        $this->postJson('/api/v1/movement/join', ['sceneId' => 'sea:mediterranean', 'hullId' => 'hero-merchant']);
        self::assertResponseIsSuccessful();
    }

    /** @param array<string, mixed> $extra */
    private function buy(string $commandId, int $units, array $extra = []): void
    {
        $listing = $this->market()->listings('gn-3164603', 1)['grain'];
        $total = (int) $this->rules()->quote($listing['line'], $listing['stock'], true, $units);
        $this->postJson(self::VENICE, ['commodity' => 'grain', 'units' => $units, 'side' => 'buy', 'maxTotal' => $this->rules()->limit($total, true), 'epoch' => 1, 'commandId' => $commandId, ...$extra]);
    }

    public function testGrainCircuitHasPairedSlowFreight(): void
    {
        $shipping = static::getContainer()->get(Shipping::class);
        $hour = 3600000;
        $rules = $this->rules();
        foreach ($shipping->catalogue() as $route => $lane) {
            if (!isset($lane['stops']) || 'gn-361058' !== $lane['a']) {
                continue;
            }
            $line = $rules->calmLines($lane['a'], 1)['grain'];
            $streams = $shipping->streams([$lane['a'], $lane['b']], 0);
            foreach ([$lane['a'] => -1, $lane['b'] => 1] as $port => $sign) {
                $calls = array_values(array_filter($streams[$port]['grain'], static fn (array $s): bool => $s[7] === $route && $s[4] === $sign));
                self::assertNotEmpty($calls);
                $call = $calls[0];
                $at = 100 * $call[3] - $call[2];
                foreach ([0 => 0, 12 => 24, 24 => 48, 48 => 24, 72 => 0] as $hours => $units) {
                    self::assertSame($sign * $units, $rules->merchant($line, [$call], $at + $hours * $hour));
                }
            }

            return;
        }
        self::fail('Missing Alexandria grain circuit.');
    }

    public function testTheServerCountsTheTimetableLikeTheBrowser(): void
    {
        /** @var array{windowMs:int,vectors:list<array{0:string,1:string,2:int,3:int,4:int}>} $parity */
        $parity = json_decode((string) file_get_contents(static::getContainer()->getParameter('app.shared_data_dir').'/economy/merchant-parity.json'), true, 32, \JSON_THROW_ON_ERROR);
        self::assertSame($parity['windowMs'], $this->rules()->merchantWindowMs());
        self::assertGreaterThan(40, \count($parity['vectors']));
        $shipping = static::getContainer()->get(Shipping::class);
        foreach ($parity['vectors'] as [$port, $good, $target, $nowMs, $units]) {
            $streams = $shipping->streams([$port], $nowMs - $parity['windowMs'])[$port][$good] ?? [];
            $line = ['target' => $target, 'value' => 100, 'flow' => 1, 'swing' => 18];
            self::assertSame($units, $this->rules()->merchant($line, $streams, $nowMs), "$port $good at $nowMs");
        }
        // The map-wide survey builds the same streams for every port in one pass.
        $all = $shipping->streams(null, 1797336000000 - $parity['windowMs']);
        self::assertSame($shipping->streams(['gn-3164603'], 1797336000000 - $parity['windowMs'])['gn-3164603'], $all['gn-3164603']);
    }

    public function testNoPriceStepsAtTheHalfHourAndStockStaysWithinTheStalls(): void
    {
        $clock = static::mockTime('2026-12-15 12:29:59 UTC');
        $clock->sleep(0.999);
        $before = $this->stocks();
        $clock->sleep(0.001);
        // Merchant lots no longer expire at :00 and :30: an untouched line is the same a millisecond either side.
        self::assertSame($before, $this->stocks());

        // An emptied line and a full one stay within [0, twice the reserve] whatever the merchants do.
        $rules = $this->rules();
        $lines = $rules->calmLines('gn-3164603', 1);
        $tick = $rules->tick($clock->now()->getTimestamp());
        $this->db()->insert('port_stock', ['settlement_id' => 'gn-3164603', 'commodity_id' => 'salt', 'units' => 0, 'tick' => $tick, 'merchant_flow' => 0, 'reserve_units' => $lines['salt']['target'], 'recovery_units' => 0]);
        $this->db()->insert('port_stock', ['settlement_id' => 'gn-3164603', 'commodity_id' => 'grain', 'units' => 2 * $lines['grain']['target'], 'tick' => $tick, 'merchant_flow' => 0, 'reserve_units' => $lines['grain']['target'], 'recovery_units' => 0]);
        $seen = ['salt' => [], 'grain' => []];
        for ($i = 0; $i < 48; ++$i) {
            $clock->sleep(1800 + 37);
            $now = $this->stocks();
            foreach (['salt', 'grain'] as $good) {
                self::assertGreaterThanOrEqual(0, $now[$good]);
                self::assertLessThanOrEqual(2 * $lines[$good]['target'], $now[$good]);
                $seen[$good][$now[$good]] = true;
            }
        }
        // With recovery switched off only the merchants move these lines: the clamp holds them at the
        // ends while the window runs one way and lets go when it turns.
        self::assertArrayHasKey(0, $seen['salt']);
        self::assertArrayHasKey(2 * $lines['grain']['target'], $seen['grain']);
        self::assertGreaterThan(1, \count($seen['salt']));
        self::assertGreaterThan(1, \count($seen['grain']));
    }

    public function testAnOrderIsPricedOnTheSameProjectionAsTheBoardAcrossTicks(): void
    {
        $clock = static::mockTime('2026-12-15 08:10:00 UTC');
        $first = $this->user('Early Factor');
        $this->client->loginUser($first);
        $this->join();
        $s0 = $this->stocks()['grain'];
        $this->buy('early-grain-0001', 40);
        self::assertResponseIsSuccessful();
        self::assertSame($s0 - 40, $this->json()['board']['stock']['grain']);
        $row = $this->db()->fetchAssociative("SELECT units, tick, merchant_flow FROM port_stock WHERE commodity_id = 'grain'");
        self::assertIsArray($row);
        $line = $this->rules()->calmLines('gn-3164603', 1)['grain'];

        // Several ticks later, with no write in between, the read is the stored balance recovered by
        // whole ticks plus the merchant units of the new moment.
        $clock->sleep(4 * 1800 + 611);
        $listing = $this->market()->listings('gn-3164603', 1)['grain'];
        $ticks = $this->rules()->tick($clock->now()->getTimestamp()) - (int) $row['tick'];
        self::assertSame(4, $ticks);
        $expected = $this->rules()->recover($line, (int) $row['units'] - (int) $row['merchant_flow'], $ticks) + $listing['merchant'];
        self::assertSame(max(0, min(2 * $line['target'], $expected)), $listing['stock']);

        // A second captain's locked order sees exactly that stock.
        $second = $this->user('Late Factor');
        $this->client->loginUser($second);
        $this->join();
        $this->buy('late-grain-00001', 10);
        self::assertSame($listing['stock'] - 10, $this->json()['receipt']['stockAfter']);
        self::assertSame($this->rules()->quote($line, $listing['stock'], true, 10), $this->json()['receipt']['total']);
        self::assertSame([], static::getContainer()->get(LedgerAudit::class)->checkAll());
    }

    public function testAQuoteOverTakenByMerchantsFillsWithinItsLimitOrRequotesAndReplaysUnchanged(): void
    {
        $clock = static::mockTime('2026-12-15 12:00:00 UTC');
        $this->client->loginUser($this->user('Patient Factor'));
        $this->join();
        $rules = $this->rules();
        $listing = $this->market()->listings('gn-3164603', 1)['grain'];
        $quoted = (int) $rules->quote($listing['line'], $listing['stock'], true, 50);
        // Wait until merchant calls have moved the grain line, then send the old quote.
        do {
            $clock->sleep(60);
            $moved = $this->market()->listings('gn-3164603', 1)['grain'];
        } while ($moved['stock'] === $listing['stock']);
        $now = (int) $rules->quote($moved['line'], $moved['stock'], true, 50);
        $this->join();
        $order = ['commodity' => 'grain', 'units' => 50, 'side' => 'buy', 'maxTotal' => $quoted, 'epoch' => 2, 'commandId' => 'patient-grain-001'];
        $this->postJson(self::VENICE, $order);
        if ($now <= $quoted) {
            self::assertSame($now, $this->json()['receipt']['total'], 'A cheaper total fills at the cheaper price.');
        } else {
            self::assertSame('price_changed', $this->errorCode());
            self::assertSame($now, $this->json()['error']['total']);
            $order['maxTotal'] = $this->json()['error']['maxTotal'];
            $this->postJson(self::VENICE, $order);
            self::assertSame($now, $this->json()['receipt']['total']);
        }
        $receipt = $this->json()['receipt'];
        $row = $this->db()->fetchAssociative("SELECT units, merchant_flow, revision, tick FROM port_stock WHERE commodity_id = 'grain'");
        // Merchants keep calling; replaying the order returns the first receipt and moves nothing.
        $clock->sleep(2 * 1800);
        $this->join();
        $this->postJson(self::VENICE, $order);
        self::assertSame($receipt, $this->json()['receipt']);
        self::assertSame($row, $this->db()->fetchAssociative("SELECT units, merchant_flow, revision, tick FROM port_stock WHERE commodity_id = 'grain'"));
        self::assertSame(1, (int) $this->db()->fetchOne("SELECT COUNT(*) FROM action_receipt WHERE command = 'market'"));
        self::assertSame([], static::getContainer()->get(LedgerAudit::class)->checkAll());
    }
}
