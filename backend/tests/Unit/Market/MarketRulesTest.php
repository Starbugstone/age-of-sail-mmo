<?php

declare(strict_types=1);

namespace App\Tests\Unit\Market;

use App\Market\MarketRules;
use PHPUnit\Framework\TestCase;

/**
 * Live order pricing (docs/economy.md#order-pricing): each order is priced along the curve from
 * the live stock, rounded once against the captain, so no sequence of orders at one quay beats a
 * single order or turns a profit without leaving port.
 *
 * @phpstan-import-type Line from MarketRules
 */
final class MarketRulesTest extends TestCase
{
    private static function dir(): string
    {
        return \dirname(__DIR__, 4).'/shared/data';
    }

    /** @return list<array{port:string,rank:int,good:string,line:Line}> */
    private static function everyLine(MarketRules $rules): array
    {
        $all = [];
        foreach (json_decode((string) file_get_contents(self::dir().'/world/mediterranean/atlas.json'), true, 32, \JSON_THROW_ON_ERROR)['towns'] as $town) {
            foreach ($rules->calmLines($town['id'], $town['rank']) as $good => $line) {
                $all[] = ['port' => $town['id'], 'rank' => $town['rank'], 'good' => $good, 'line' => $line];
            }
        }

        return $all;
    }

    /**
     * How much a buy of this many units at the balanced stock averages above the posted price, in percent.
     *
     * @param Line $line
     */
    private static function premium(MarketRules $rules, array $line, int $units): float
    {
        return 100 * (int) $rules->quote($line, $line['target'], true, $units) / ($units * $rules->unit($line, $line['target'], true)) - 100;
    }

    public function testOneUnitNeverMovesAPriceMoreThanTheStepCap(): void
    {
        $rules = new MarketRules(self::dir(), null, false);
        $tiers = [18, 30, 45, 65];
        $capped = 0;
        foreach (self::everyLine($rules) as ['port' => $port, 'rank' => $rank, 'good' => $good, 'line' => $line]) {
            // stepCapPercent is 5: a line of a few units swings less than its tier.
            self::assertSame(min($tiers[$rank - 1], 5 * $line['target']), $line['swing'], $port.'/'.$good);
            $capped += $line['swing'] < $tiers[$rank - 1] ? 1 : 0;
            // So the first unit either way stays within half a step (2.5%) of the line's value,
            // before the spread. Uncapped, a village wanting three blocks of marble posted 85% of
            // the line's value for the first block and 44% for the third.
            self::assertGreaterThanOrEqual(intdiv($line['value'] * 975 * 95, 100000) - 1, $rules->unit($line, $line['target'], false), $port.'/'.$good);
            self::assertLessThanOrEqual(intdiv($line['value'] * 1025 * 105, 100000) + 1, $rules->unit($line, $line['target'], true), $port.'/'.$good);
        }
        self::assertGreaterThan(600, $capped, 'Village lines of regional goods are capped.');
        // Staples keep their tier swing everywhere.
        self::assertSame(65, $rules->calmLines('gn-3181402', 4)['grain']['swing']);
    }

    public function testABulkOrderPaysAlongTheCurveAsTheDecisionRecordSays(): void
    {
        $rules = new MarketRules(self::dir());
        $venice = $rules->calmLines('gn-3164603', 1)['grain'];
        self::assertSame(186, $rules->unit($venice, 624, true));
        self::assertSame([930, 841], [$rules->quote($venice, 624, true, 5), $rules->quote($venice, 619, false, 5)]);
        $premium = static fn (string $port, int $rank, int $units): float => self::premium($rules, $rules->calmLines($port, $rank)['grain'], $units);
        self::assertEqualsWithDelta(1.4, $premium('gn-3164603', 1, 100), 0.05);
        self::assertEqualsWithDelta(8.6, $premium('gn-3164603', 1, 600), 0.05);
        $burano = $rules->calmLines('gn-3181402', 4)['grain'];
        self::assertGreaterThan(28, $premium('gn-3181402', 4, $burano['target']));
        self::assertLessThan(34, $premium('gn-3181402', 4, $burano['target']));
        self::assertNull($rules->quote($burano, 1, true, 2));
        self::assertNull($rules->quote($burano, 50, false, 1));
    }

    public function testASplitOrderNeverCostsLessThanOneOrder(): void
    {
        $rules = new MarketRules(self::dir());
        $lines = self::everyLine($rules);
        mt_srand(11);
        for ($i = 0; $i < 600; ++$i) {
            $line = $lines[mt_rand(0, \count($lines) - 1)]['line'];
            $buy = 0 === $i % 2;
            $stock = $buy ? mt_rand(1, 2 * $line['target']) : mt_rand(0, 2 * $line['target'] - 1);
            $units = mt_rand(1, $buy ? $stock : 2 * $line['target'] - $stock);
            $whole = (int) $rules->quote($line, $stock, $buy, $units);
            $parts = 0;
            for ($left = $units, $at = $stock; $left > 0; $left -= $n, $at += $buy ? -$n : $n) {
                $n = mt_rand(1, $left);
                $parts += (int) $rules->quote($line, $at, $buy, $n);
            }
            $buy ? self::assertGreaterThanOrEqual($whole, $parts) : self::assertLessThanOrEqual($whole, $parts);
        }
    }

    public function testDrainWaitResellAndDumpWaitBuybackNeverProfitAtAnyTier(): void
    {
        $rules = new MarketRules(self::dir());
        $ranks = [];
        foreach (self::everyLine($rules) as ['rank' => $rank, 'line' => $line]) {
            $ranks[$rank] = true;
            $t = $line['target'];
            foreach (array_unique([1, min(5, $t), intdiv($t + 2, 3), $t]) as $units) {
                $paid = (int) $rules->quote($line, $t, true, $units);
                $sold = (int) $rules->quote($line, $t, false, $units);
                foreach ([0, 1, 3, 10, 60] as $ticks) {
                    $earned = $rules->quote($line, $rules->recover($line, $t - $units, $ticks), false, $units);
                    self::assertLessThan($paid, $earned);
                    if (0 === $ticks) {
                        self::assertGreaterThan(0.09, ($paid - $earned) / $paid, 'A same-port round trip loses the spread.');
                    }
                    $cost = $rules->quote($line, $rules->recover($line, $t + $units, $ticks), true, $units);
                    self::assertGreaterThan($sold, $cost);
                }
            }
        }
        ksort($ranks);
        self::assertSame([1, 2, 3, 4], array_keys($ranks));
    }

    public function testRecoveryScalesWithEachLineAndItsMerchantTraffic(): void
    {
        $rules = new MarketRules(self::dir());
        $data = json_decode((string) file_get_contents(self::dir().'/economy/coastal-markets.json'), true, 32, \JSON_THROW_ON_ERROR);
        $busy = $data['merchants']['recoveryCallsPerDay'];
        $served = 0;
        foreach (self::everyLine($rules) as ['port' => $port, 'good' => $id, 'rank' => $rank, 'line' => $line]) {
            $tier = $data['tiers'][$rank - 1];
            $calls = $rules->trade($port)['traffic'][$id] ?? 0;
            self::assertSame(max(1, (int) ceil($tier['flow'] * $line['target'] * ($busy + $calls) / ($tier['reserve'] * $busy))), $line['flow']);
            // A line no lane serves keeps the size-scaled rate, about a twentieth of its target.
            if (0 === $calls) {
                self::assertLessThanOrEqual(intdiv($line['target'], 19) + 1, $line['flow']);
            } else {
                ++$served;
            }
        }
        self::assertGreaterThan(1000, $served);
        // Venice grain: 169 trading calls a day raise its 32 sacks a half-hour by about half.
        self::assertSame(169, $rules->trade('gn-3164603')['traffic']['grain'] ?? null);
        self::assertSame(48, $rules->calmLines('gn-3164603', 1)['grain']['flow']);
    }

    public function testTheOrderLimitAllowsTwoPercent(): void
    {
        $rules = new MarketRules(self::dir());
        self::assertSame([10200, 9800, 1, 1], [$rules->limit(10000, true), $rules->limit(10000, false), $rules->limit(1, true), $rules->limit(1, false)]);
    }
}
