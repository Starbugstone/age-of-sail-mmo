<?php

declare(strict_types=1);

namespace App\Tests\Unit\Movement;

use App\Movement\MerchantFleet;
use App\Movement\PortArrivals;
use App\Movement\Shipping;
use Doctrine\DBAL\Connection;
use PHPUnit\Framework\TestCase;
use Symfony\Component\Cache\Adapter\ArrayAdapter;

/**
 * Counting and levels of expected arrivals (docs/economy.md#expected-arrivals). The browser counts
 * solo arrivals with its own copy (frontend/apps/ocean-lab/src/atlas/arrivals.ts); both pin
 * shared/data/economy/arrivals-parity.json.
 *
 * @phpstan-import-type Lane from Shipping
 * @phpstan-import-type Vessel from MerchantFleet
 */
final class PortArrivalsTest extends TestCase
{
    private const HOUR = 3_600_000;

    private static function dir(): string
    {
        return \dirname(__DIR__, 4).'/shared/data';
    }

    /** @return Lane */
    private static function lane(int $trip = 10 * self::HOUR): array
    {
        return ['from' => 'Home', 'to' => 'Away', 'a' => 'gn-1', 'b' => 'gn-2', 'outbound' => 'grain', 'inbound' => 'salt', 'line' => [[0, 0, 0], [1000, 0, $trip - 25000]], 'trip' => $trip, 'count' => 1, 'patrols' => []];
    }

    /** @return Vessel */
    private static function ship(int $phase, bool $trades = true, int $fromMs = 0, int $toMs = PHP_INT_MAX): array
    {
        return ['armed' => false, 'id' => 1, 'route' => 0, 'slot' => 0, 'phase' => $phase, 'trades' => $trades, 'revision' => 0, 'name' => 'Test', 'hullId' => 'hero-merchant', 'role' => 'Market carrier', 'faction' => 'Merchants', 'fromMs' => $fromMs, 'toMs' => $toMs];
    }

    private static function fleet(): MerchantFleet
    {
        // Only generated() is used here: it reads merchants.json, never the database.
        return new MerchantFleet(self::dir(), self::createStub(Connection::class));
    }

    private static function arrivals(): PortArrivals
    {
        $cache = new ArrayAdapter();
        $fleet = self::fleet();

        return new PortArrivals(self::dir(), new Shipping(self::dir(), $cache, $fleet), $fleet, $cache);
    }

    public function testAShipArrivesAtTheFarEndThenBackHomeOncePerRoundTrip(): void
    {
        $trip = 10 * self::HOUR;
        $lanes = [0 => self::lane($trip)];
        // Phase 0: leaves home at t = 0, reaches the far end at trip − 25 s and home at 2·trip − 25 s.
        $far = $trip - 25000;
        $home = 2 * $trip - 25000;
        self::assertSame(['gn-2' => 1, 'gn-1' => 0], PortArrivals::count($lanes, [self::ship(0)], $far - 1, $far));
        self::assertSame(['gn-2' => 0, 'gn-1' => 0], PortArrivals::count($lanes, [self::ship(0)], $far, $far + self::HOUR), 'An arrival at the window start belongs to the window before.');
        self::assertSame(['gn-2' => 0, 'gn-1' => 1], PortArrivals::count($lanes, [self::ship(0)], $home - self::HOUR, $home));
        self::assertSame(['gn-2' => 5, 'gn-1' => 5], PortArrivals::count($lanes, [self::ship(0)], 0, 10 * $trip));
        // A phase shifts the timetable earlier: phase p arrives p milliseconds sooner.
        self::assertSame(['gn-2' => 1, 'gn-1' => 0], PortArrivals::count($lanes, [self::ship(self::HOUR)], $far - self::HOUR - 1, $far - self::HOUR));
    }

    public function testOnlyTradingShipsOnAKnownLaneDuringTheirAssignmentCount(): void
    {
        $trip = 10 * self::HOUR;
        $lanes = [0 => self::lane($trip)];
        $window = [0, 4 * $trip];
        self::assertSame([], PortArrivals::count($lanes, [self::ship(0, trades: false)], ...$window));
        self::assertSame([], PortArrivals::count([], [self::ship(0)], ...$window), 'A route missing from the timetable counts nothing.');
        // Assigned from the middle of the window: only the second round trip's calls count.
        self::assertSame(['gn-2' => 1, 'gn-1' => 1], PortArrivals::count($lanes, [self::ship(0, fromMs: 2 * $trip)], ...$window));
        // Retired after the first far-end call.
        self::assertSame(['gn-2' => 1, 'gn-1' => 0], PortArrivals::count($lanes, [self::ship(0, toMs: $trip)], ...$window));
        self::assertSame([], PortArrivals::count($lanes, [self::ship(0, fromMs: $window[1])], ...$window));
    }

    public function testCountsMatchTheRenderedTimetable(): void
    {
        $cache = new ArrayAdapter();
        $fleet = self::fleet();
        $shipping = new Shipping(self::dir(), $cache, $fleet);
        $lanes = $shipping->catalogue();
        $t0 = 1797163200000;
        foreach ([0, 1, 345, ...array_keys(array_filter($lanes, static fn (array $lane) => isset($lane['stops'])))] as $route) {
            $lane = $lanes[$route];
            $ship = $fleet->generated($route, 4, $lane);
            $counted = PortArrivals::count([$route => $lane], [$ship], $t0, $t0 + 2 * $lane['trip']);
            // Walk one full cycle and count each transition from sailing to unloading.
            $ports = array_column(Shipping::stops($lane), 'port', 'name');
            $seen = array_fill_keys($ports, 0);
            $before = $shipping->position($lane, $ship, $t0);
            for ($t = $t0 + 1000; $t <= $t0 + 2 * $lane['trip']; $t += 1000) {
                $now = $shipping->position($lane, $ship, $t);
                if ($before['knots'] > 0 && 0.0 === $now['knots']) {
                    $port = $ports[$now['destination']];
                    ++$seen[$port];
                }
                $before = $now;
            }
            self::assertSame(\count($ports), array_sum($seen), 'Route '.$route);
            self::assertEquals($seen, $counted, 'Route '.$route);
        }
    }

    public function testLevelsFollowTheSharedThresholds(): void
    {
        $arrivals = self::arrivals();
        foreach ([0 => 'quiet', 7 => 'quiet', 8 => 'busy', 13 => 'busy', 14 => 'crowded', 400 => 'crowded'] as $due => $level) {
            self::assertSame($level, $arrivals->level($due), (string) $due);
        }
    }

    public function testTheBoardMatchesTheBrowserForTheBuiltInTimetable(): void
    {
        /** @var array{fromMs:int,windowMs:int,ports:array<string,int>,levels:array<string,int>,total:int} $parity */
        $parity = json_decode((string) file_get_contents(self::dir().'/economy/arrivals-parity.json'), true, 16, \JSON_THROW_ON_ERROR);
        $fleet = self::fleet();
        $lanes = (new Shipping(self::dir(), new ArrayAdapter(), $fleet))->catalogue();
        // The built-in timetable, without assignments, as the browser's solo chart counts it.
        $ships = (static function () use ($lanes, $fleet): \Generator {
            foreach ($lanes as $route => $lane) {
                for ($slot = 0; $slot < $lane['count']; $slot += 4) {
                    yield $fleet->generated($route, $slot, $lane);
                }
            }
        })();
        $counts = PortArrivals::count($lanes, $ships, $parity['fromMs'], $parity['fromMs'] + $parity['windowMs']);
        foreach ($parity['ports'] as $port => $due) {
            self::assertSame($due, $counts[$port] ?? 0, $port);
        }
        self::assertSame($parity['total'], array_sum($counts));
        $arrivals = self::arrivals();
        $levels = array_count_values(array_map($arrivals->level(...), array_values(array_filter($counts))));
        ksort($levels);
        self::assertSame($parity['levels'], $levels);
    }
}
