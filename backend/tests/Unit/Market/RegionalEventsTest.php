<?php

declare(strict_types=1);

namespace App\Tests\Unit\Market;

use App\Market\MarketRules;
use App\Market\RegionalEvents;
use PHPUnit\Framework\TestCase;

/**
 * Regional market events (docs/economy.md#regional-market-events): a pure schedule drawn from the
 * seed and the UTC date, ramped so no price steps, and a projection that crosses an event
 * boundary at the old rate up to it and the new rate after, exactly and in bounded work.
 *
 * @phpstan-import-type Line from MarketRules
 */
final class RegionalEventsTest extends TestCase
{
    /** 2026-12-15 00:00 UTC, in half-hour ticks. */
    private const DAY = 998_496;
    private const SICILY_GRAIN = ['gn-2523920', 1, 'grain'];

    private static function dir(): string
    {
        return \dirname(__DIR__, 4).'/shared/data';
    }

    /** @return array<string,mixed> */
    private static function config(): array
    {
        /** @var array<string,mixed> */
        return json_decode((string) file_get_contents(self::dir().'/economy/market-events.json'), true, 32, \JSON_THROW_ON_ERROR);
    }

    public function testTheSameDateAndSeedGiveTheSameEvents(): void
    {
        $a = new RegionalEvents(self::dir());
        $b = new RegionalEvents(self::dir());
        $events = $a->between(self::DAY, self::DAY + 48 * 60);
        self::assertGreaterThan(40, \count($events), 'About one event per region and window.');
        self::assertSame($events, $b->between(self::DAY, self::DAY + 48 * 60));
        // Asking in another order, or for one window at a time, draws nothing different.
        $pieces = [];
        foreach (range(59, 0, -1) as $day) {
            $pieces = [...$b->between(self::DAY + 48 * $day, self::DAY + 48 * ($day + 1)), ...$pieces];
        }
        self::assertSame(array_map(static fn (array $e): string => $e['key'], $events), array_values(array_unique(array_map(static fn (array $e): string => $e['key'], $pieces))));
        $other = new RegionalEvents(self::dir(), 7);
        self::assertNotSame($events, $other->between(self::DAY, self::DAY + 48 * 60), 'Another seed draws another schedule.');
        self::assertSame([], (new RegionalEvents(self::dir(), null, false))->between(self::DAY, self::DAY + 48 * 60), 'Disabled, every window is calm.');
    }

    public function testEveryEventIsBoundedAndLeavesAQuietRunBeforeTheNextWindow(): void
    {
        $c = self::config();
        $events = new RegionalEvents(self::dir());
        $byRegion = [];
        foreach ($events->between(self::DAY - 48 * 400, self::DAY + 48 * 400) as $e) {
            self::assertGreaterThanOrEqual($c['minDurationTicks'], $e['end'] - $e['start']);
            self::assertLessThanOrEqual($c['maxDurationTicks'], $e['end'] - $e['start']);
            self::assertGreaterThanOrEqual(2 * $c['rampTicks'], $e['end'] - $e['start'], 'Full strength is reached.');
            $byRegion[$e['region']][] = $e;
        }
        self::assertCount(11, $byRegion);
        $window = 48 * $c['windowDays'];
        self::assertGreaterThanOrEqual($c['quietTicks'], $window - $c['startWithinTicks'] + 1 - $c['maxDurationTicks'], 'The tuning leaves the quiet run.');
        foreach ($byRegion as $region => $list) {
            for ($i = 1; $i < \count($list); ++$i) {
                self::assertGreaterThanOrEqual($c['quietTicks'], $list[$i]['start'] - $list[$i - 1]['end'], $region.': one event at a time, then a quiet run.');
            }
            // The quiet run that projection relies on is free of every event of the region.
            $q = $events->settled($region, self::DAY - 48 * 30, self::DAY);
            self::assertNotNull($q);
            foreach ($list as $e) {
                self::assertFalse($e['start'] < $q && $e['end'] > $q - $c['quietTicks'], $region);
            }
        }
    }

    public function testShiftsRampWithoutAStepAndStayWithinTheirKind(): void
    {
        $c = self::config();
        $events = new RegionalEvents(self::dir());
        $limits = [];
        foreach ($c['kinds'] as $kind) {
            $limits[$kind['id']] = $kind;
        }
        $seen = 0;
        foreach ($events->between(self::DAY, self::DAY + 48 * 90) as $e) {
            $kind = $limits[$e['kind']];
            $previous = $events->shift($e['region'], $e['commodity'], $e['start'] - 1);
            self::assertSame(['target' => 0, 'value' => 0], $previous, 'Calm before the start tick.');
            for ($k = $e['start']; $k <= $e['end']; ++$k) {
                $shift = $events->shift($e['region'], $e['commodity'], $k);
                foreach (['target', 'value'] as $f) {
                    $full = $kind[$f.'Percent'];
                    self::assertLessThanOrEqual((int) ceil(abs($full) / $c['rampTicks']), abs($shift[$f] - $previous[$f]), $e['key'].' '.$f.' at '.$k);
                    self::assertLessThanOrEqual(abs($full), abs($shift[$f]));
                    self::assertTrue(0 === $shift[$f] || ($shift[$f] <=> 0) === ($full <=> 0));
                }
                if ($k >= $e['start'] + $c['rampTicks'] - 1 && $k < $e['end'] - $c['rampTicks'] + 1) {
                    self::assertSame(['target' => $kind['targetPercent'], 'value' => $kind['valuePercent']], $shift, 'Full between the ramps.');
                }
                if (0 === $k % 48) {
                    ++$seen;
                }
                $previous = $shift;
            }
            self::assertSame(['target' => 0, 'value' => 0], $previous, 'Calm again at the end tick.');
            // Another good of the region is untouched.
            self::assertSame(['target' => 0, 'value' => 0], $events->shift($e['region'], 'grain' === $e['commodity'] ? 'salt' : 'grain', $e['start'] + $c['rampTicks']));
        }
        self::assertGreaterThan(20, $seen, 'Events cross midnight without a step.');
    }

    public function testChangesListEveryTickWhereTheShiftMoves(): void
    {
        $events = new RegionalEvents(self::dir());
        foreach ($events->regions() as $region) {
            foreach (['grain', 'wine', 'olive-oil', 'timber', 'fresh-fish', 'salted-fish', 'salt', 'cotton', 'sugar'] as $good) {
                $from = self::DAY;
                $to = self::DAY + 48 * 21;
                $changes = $events->changes($region, $good, $from, $to);
                $moved = [];
                for ($k = $from + 1; $k < $to; ++$k) {
                    if ($events->shift($region, $good, $k) !== $events->shift($region, $good, $k - 1)) {
                        $moved[] = $k;
                    }
                }
                self::assertSame([], array_diff($moved, $changes), $region.'/'.$good);
                self::assertSame($changes, array_values(array_unique($changes)));
                self::assertLessThanOrEqual(2 * 12 * 5, \count($changes));
            }
        }
    }

    /** One tick at a time, at the line in force during each half hour: the rule advance() must equal. */
    /**
     * @param Line $l
     *
     * @return Line
     */
    private static function slow(array $l): array
    {
        return [...$l, 'flow' => 1];
    }

    /**
     * @param Line $l
     *
     * @return Line
     */
    private static function stopped(array $l): array
    {
        return [...$l, 'flow' => 0];
    }

    /**
     * The line in force during a half hour, read from the rules once. The walks below overlap.
     *
     * @return \Closure(int): Line
     */
    private static function line(MarketRules $rules, string $port, int $rank, string $id): \Closure
    {
        $known = [];

        return static function (int $k) use (&$known, $rules, $port, $rank, $id): array {
            return $known[$k] ??= $rules->lines($port, $rank, $k)[$id];
        };
    }

    /** @param \Closure(int): Line $line */
    private static function stepwise(MarketRules $rules, \Closure $line, int $units, int $from, int $to, ?\Closure $policy = null): int
    {
        $policy ??= static fn (array $line): array => $line;
        for ($k = $from; $k < $to; ++$k) {
            $units = $rules->recover($policy($line($k)), $units, 1);
        }

        return $units;
    }

    public function testProjectionAcrossAnEventBoundaryIsExact(): void
    {
        $rules = new MarketRules(self::dir());
        $events = $rules->events();
        $checked = 0;
        foreach ($events->between(self::DAY, self::DAY + 48 * 30) as $e) {
            $port = $events->ports($e['region'])[0] ?? null;
            $town = null === $port ? null : self::town($port);
            if (null === $town || !isset($rules->calmLines($port, $town['rank'])[$e['commodity']])) {
                continue;
            }
            $line = $rules->calmLines($port, $town['rank'])[$e['commodity']];
            $lineAt = self::line($rules, $port, $town['rank'], $e['commodity']);
            /** @var list<(\Closure(Line): Line)|null> $policies */
            $policies = [null, static fn (array $l): array => [...$l, 'value' => 999], static fn (array $l): array => [...$l, 'target' => 50, 'flow' => 3], static fn (array $l): array => [...$l, 'flow' => 1]];
            foreach ([0, intdiv($line['target'], 3), $line['target'], 2 * $line['target']] as $units) {
                foreach ([[$e['start'] - 30, $e['start'] + 5], [$e['start'] + 3, $e['end'] + 4], [$e['start'] - 100, $e['end'] + 60], [$e['end'] - 7, $e['end'] + 1], [$e['start'], $e['start']]] as [$from, $to]) {
                    foreach ($policies as $policy) {
                        self::assertSame(
                            self::stepwise($rules, $lineAt, $units, $from, $to, $policy),
                            $rules->advance($port, $town['rank'], $e['commodity'], $units, $from, $to, $policy),
                            $e['key'].' '.$units.' '.$from.'..'.$to,
                        );
                        ++$checked;
                    }
                }
            }
        }
        self::assertGreaterThan(500, $checked);
    }

    public function testALongGapSettlesInBoundedWorkToWhatTheFullWalkGives(): void
    {
        $rules = new MarketRules(self::dir());
        [$port, $rank, $good] = self::SICILY_GRAIN;
        $line = $rules->calmLines($port, $rank)[$good];
        $lineAt = self::line($rules, $port, $rank, $good);
        foreach ([0, 7, $line['target'], 2 * $line['target']] as $units) {
            foreach (range(self::DAY, self::DAY + 48 * 40, 97) as $to) {
                // Any start within bounds has settled by the quiet run, so a 30-day walk is the whole truth.
                $walked = self::stepwise($rules, $lineAt, $units, $to - 1440, $to);
                self::assertSame($walked, $rules->advance($port, $rank, $good, $units, 0, $to), (string) $to);
                self::assertSame($walked, $rules->rest($port, $rank, $good, $to), 'An untouched line is the same line, never traded.');
            }
        }
        // A recovery rate too slow to settle walks at most MAX_CATCHUP_TICKS back.
        $slow = self::slow(...);
        self::assertSame(
            self::stepwise($rules, $lineAt, 3, self::DAY - MarketRules::MAX_CATCHUP_TICKS, self::DAY, $slow),
            $rules->advance($port, $rank, $good, 3, 0, self::DAY, $slow),
        );
        $stopped = self::stopped(...);
        self::assertSame(3, $rules->advance($port, $rank, $good, 3, 0, self::DAY, $stopped));
    }

    public function testTheVersionKeysEveryPriceCacheOnTheShiftsInForce(): void
    {
        $rules = new MarketRules(self::dir());
        $e = $rules->events()->between(self::DAY, self::DAY + 48 * 10)[0];
        $calm = $e['start'] - 1;
        while ([] !== $rules->events()->between($calm, $calm + 1)) {
            --$calm;
        }
        $versions = array_map($rules->version(...), [$calm, $e['start'], $e['start'] + 1, $e['start'] + 30, $e['start'] + 31]);
        self::assertSame($versions[3], $versions[4], 'A full-strength event holds the key.');
        self::assertCount(4, array_unique($versions), 'Calm, each ramp step and full strength differ.');
        self::assertStringEndsWith('-calm', $rules->version($calm));
        self::assertNotSame($rules->version($calm), (new MarketRules(self::dir(), 4242))->version($calm), 'The server schedule keys apart from the public one.');
        self::assertNotSame($rules->version($calm), (new MarketRules(self::dir(), null, false))->version($calm));
    }

    public function testTheServerSeedIsItsOwnSettingAndProductionRequiresIt(): void
    {
        self::assertSame(123456789, MarketRules::eventSeed(' 123456789 ', 'prod', true));
        self::assertSame(999_999_999_999_999_999, MarketRules::eventSeed('999999999999999999', 'prod', true));
        foreach (['dev', 'test'] as $env) {
            self::assertNull(MarketRules::eventSeed('', $env, true), 'Unset, '.$env.' uses the public seed.');
        }
        self::assertNull(MarketRules::eventSeed('', 'prod', false), 'Calm markets need no seed.');
        foreach (['', '0', '-5', '12a', '1e9', '0123', '1000000000000000000'] as $raw) {
            try {
                MarketRules::eventSeed($raw, 'prod', true);
                self::fail('Accepted '.var_export($raw, true));
            } catch (\RuntimeException $e) {
                self::assertStringContainsString('MARKET_EVENT_SEED', $e->getMessage());
            }
        }

        $public = new MarketRules(self::dir());
        $a = MarketRules::fromEnv(self::dir(), '4242', 'prod', true);
        $b = new MarketRules(self::dir(), 4243);
        self::assertSame($a->events()->between(self::DAY, self::DAY + 48 * 60), (new RegionalEvents(self::dir(), 4242))->between(self::DAY, self::DAY + 48 * 60));
        self::assertNotSame($a->events()->between(self::DAY, self::DAY + 48 * 60), $b->events()->between(self::DAY, self::DAY + 48 * 60), 'Changing the seed redraws the schedule.');
        self::assertNotSame($public->events()->between(self::DAY, self::DAY + 48 * 60), $a->events()->between(self::DAY, self::DAY + 48 * 60));
        self::assertNotSame($a->version(self::DAY), $b->version(self::DAY), 'Every price cache keys on the seed.');
    }

    public function testEventsMoveTheirLineOnlyAtOnePlace(): void
    {
        $rules = new MarketRules(self::dir());
        $events = $rules->events();
        $e = $events->between(self::DAY, self::DAY + 48 * 10)[0];
        $port = $events->ports($e['region'])[0];
        $town = self::town($port);
        $full = $e['start'] + 20;
        $calm = $rules->calmLines($port, $town['rank']);
        $now = $rules->lines($port, $town['rank'], $full);
        foreach ($calm as $id => $line) {
            if ($id !== $e['commodity']) {
                self::assertSame($line, $now[$id]);
                continue;
            }
            self::assertSame(max(2, intdiv($line['target'] * (100 + $e['targetPercent']), 100)), $now[$id]['target']);
            self::assertSame(intdiv($line['value'] * (100 + $e['valuePercent']), 100), $now[$id]['value']);
            self::assertSame([$line['flow'], $line['swing']], [$now[$id]['flow'], $now[$id]['swing']], 'Recovery speed and swing are kept.');
        }
    }

    /** @return array{id:string,rank:int} */
    private static function town(string $port): array
    {
        static $towns = null;
        $towns ??= array_column(json_decode((string) file_get_contents(self::dir().'/world/mediterranean/atlas.json'), true, 32, \JSON_THROW_ON_ERROR)['towns'], null, 'id');

        return $towns[$port];
    }
}
