<?php

declare(strict_types=1);

namespace App\Tests\Unit\Economy\Rules;

use App\Economy\Rules\EconomyCatalogue;
use App\Economy\Rules\EconomyCatalogueLoader;
use App\Economy\Rules\GuideCounters;
use App\Economy\Rules\LedgerLine;
use App\Economy\Rules\Outcome;
use App\Economy\Rules\Refusal;
use App\Economy\Rules\RuleState;
use PHPUnit\Framework\Assert;

final class RuleFixtures
{
    public const BRIG_KG = 120000;
    public const COASTER = ['hero-merchant', 'lateen-coaster'];

    private static ?EconomyCatalogue $catalogue = null;

    public static function sharedDataDir(): string
    {
        return \dirname(__DIR__, 5).'/shared/data';
    }

    public static function catalogue(): EconomyCatalogue
    {
        return self::$catalogue ??= (new EconomyCatalogueLoader(self::sharedDataDir()))->load();
    }

    /**
     * @param array<string, int> $hold
     * @param array<string, int> $entrepot
     * @param list<string>       $owned
     */
    public static function state(
        int $purse = 30000,
        array $hold = [],
        array $entrepot = [],
        ?string $berth = 'velastra',
        string $hull = 'hero-merchant',
        array $owned = ['hero-merchant'],
        ?GuideCounters $guide = null,
    ): RuleState {
        return new RuleState($purse, $hold, $entrepot, $hull, $owned, $guide ?? new GuideCounters(), $berth);
    }

    public static function outcome(Outcome|Refusal $result): Outcome
    {
        if ($result instanceof Refusal) {
            Assert::fail(\sprintf('Refused with %s: %s', $result->code, $result->message));
        }

        return $result;
    }

    public static function assertRefused(string $code, Outcome|Refusal $result): void
    {
        Assert::assertInstanceOf(Refusal::class, $result);
        Assert::assertSame($code, $result->code);
        Assert::assertNotSame('', $result->message);
    }

    /** The ledger lines of an outcome add up to exactly the change of every balance. */
    public static function assertConserved(RuleState $before, Outcome $outcome): void
    {
        $sums = [];
        foreach ($outcome->ledger as $line) {
            Assert::assertNotSame(0, $line->delta);
            Assert::assertNotSame('', $line->counterparty);
            Assert::assertSame(LedgerLine::PURSE === $line->account, LedgerLine::SILVER === $line->asset);
            $key = $line->account.'/'.$line->asset;
            $sums[$key] = ($sums[$key] ?? 0) + $line->delta;
        }
        $after = $outcome->state;
        $changes = ['purse/silver' => $after->purseMinor - $before->purseMinor];
        foreach (['hold' => [$before->hold, $after->hold], 'entrepot' => [$before->entrepot, $after->entrepot]] as $account => [$old, $new]) {
            foreach (array_keys($old + $new) as $id) {
                $changes[$account.'/'.$id] = ($new[$id] ?? 0) - ($old[$id] ?? 0);
            }
        }
        $changes = array_filter($changes);
        ksort($changes);
        ksort($sums);
        Assert::assertSame($changes, $sums);

        Assert::assertGreaterThanOrEqual(0, $after->purseMinor);
        Assert::assertLessThanOrEqual(EconomyCatalogue::MAX_MINOR, $after->purseMinor);
        foreach ([...array_values($after->hold), ...array_values($after->entrepot)] as $units) {
            Assert::assertGreaterThan(0, $units);
        }
        Assert::assertSame($before->berth, $after->berth);
    }

    /** @return list<array<string, int|string>> */
    public static function lines(Outcome $outcome): array
    {
        return array_map(static fn (LedgerLine $line): array => $line->toArray(), $outcome->ledger);
    }
}
