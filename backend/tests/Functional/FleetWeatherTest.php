<?php

declare(strict_types=1);

namespace App\Tests\Functional;

use App\Movement\FleetArchive;
use App\Movement\FleetWeather;
use App\Movement\MerchantFleet;
use App\Movement\PortArrivals;
use App\Movement\Pose;
use App\Movement\Shipping;
use App\Weather\WeatherRegions;
use App\Weather\WeatherStore;

final class FleetWeatherTest extends WebCase
{
    public function testBunchedMonacoCoastersOpenWaterWithoutMovingAnExistingCargoOrRewritingDeparture(): void
    {
        $container = static::getContainer();
        $shipping = $container->get(Shipping::class);
        $fleet = $container->get(MerchantFleet::class);
        $lane = $shipping->catalogue()[250];
        self::assertSame('Monaco', $lane['from']);
        $at = 1790951400000;
        // Sailing milliseconds from a weather replay. A carrier trails the four coasters.
        $positions = [7 => 574113, 14 => 572477, 21 => 570840, 13 => 567568, 20 => 565931];
        $frame = $ships = [];
        foreach ($positions as $slot => $elapsed) {
            $ship = $ships[$slot] = $fleet->generated(250, $slot, $lane);
            $frame[$ship['id']] = [$at - ($at + $ship['phase'] - $elapsed) % (2 * $lane['trip']), 0, $at - 900000, 0];
        }
        $carrier = $ships[20];
        self::assertTrue($carrier['trades']);
        $container->get(FleetArchive::class)->save(intdiv(250, FleetArchive::BLOCK), $at - 1000, $frame, [], '');
        $start = Shipping::pose($lane, $carrier, $frame[$carrier['id']][0]);
        $cell = $container->get(WeatherRegions::class)->catalogue()->regionForScene('sea:mediterranean', $start['x'], $start['z']);
        $container->get(FleetWeather::class)->publish($at, [[
            'region_id' => $cell, 'observed_at_ms' => $at, 'fetched_at_ms' => $at, 'wind_from_deg' => fmod($start['heading'] + 180, 360),
            'wind_speed_ms' => 8.0, 'gust_ms' => null, 'sea_state' => 'breeze', 'cloud_cover' => null, 'precipitation_mm' => null, 'source' => 'fixture', 'stale' => false,
        ]]);
        $shipping->prepare([250], $at);
        $previous = null;
        foreach ($ships as $slot => $ship) {
            $pose = $shipping->position($lane, $ship, $at);
            self::assertSame($at - $positions[$slot], $pose['startMs']);
            self::assertSame($at - 900000, $pose['departedAt'] ?? null);
            $end = $shipping->position($lane, $ship, $at + 1800000);
            if ($previous) {
                self::assertGreaterThan(60, hypot($previous['x'] - $end['x'], $previous['z'] - $end['z']));
                self::assertGreaterThan($previous['startMs'], $end['startMs']);
            }
            $previous = $end;
        }

        $clock = $shipping->clocks([250], $at, $at + 3600000)[$carrier['id'].'/0'];
        $arrival = $clock->crossing($frame[$carrier['id']][0] - $positions[20] + $lane['trip'] - 25000);
        self::assertGreaterThan(0, $shipping->position($lane, $carrier, $arrival - 1)['knots']);
        self::assertSame(0.0, $shipping->position($lane, $carrier, $arrival)['knots']);
    }

    public function testChangingARegistryColumnPreservesEarlierCargoAfterLiveRosterCompaction(): void
    {
        $archive = new FleetArchive($this->db());
        for ($i = 1; $i <= 6; ++$i) {
            $at = $i * 1000;
            $registry = $i <= 2 ? ['1/0', '2/0'] : ['2/0', '1/1'];
            $first = pack('JC', $at, 100);
            $second = pack('JC', 1000 + ($i - 1) * 550, 55);
            $archive->save(0, $at, [2 => [1000 + ($i - 1) * 550, 55, 500, 0]], $registry, $i <= 2 ? $first.$second : $second.$first);
            $archive->compact($at);
        }
        self::assertSame(5, (int) $this->db()->fetchOne('SELECT COUNT(*) FROM npc_passage WHERE LENGTH(fleet)>0'));
        $history = $archive->history([0], 1000, 6000);
        self::assertSame(1550, $history['2/0']->at(2000));
        self::assertSame(2100, $history['2/0']->at(3000));
        self::assertSame(3750, $history['2/0']->at(6000));
        self::assertSame(1500, $history['1/0']->at(1500));
        self::assertSame(4000, $history['1/1']->at(4000));
        $archive->compact(17 * 86400000 + 4500);
        self::assertSame([4000, 5000, 6000], array_map('intval', $this->db()->fetchFirstColumn('SELECT effective_ms FROM npc_passage ORDER BY effective_ms')));
    }

    public function testPublishedStormHoldsTheVisibleShipAndItsCargoUntilItResumes(): void
    {
        $container = static::getContainer();
        $shipping = $container->get(Shipping::class);
        $lane = $shipping->catalogue()[0];
        $ship = $container->get(MerchantFleet::class)->generated(0, 0, $lane);
        self::assertTrue($ship['trades']);
        $trip = $lane['trip'];
        // Choose the last minute before a real carrier begins its dwell.
        $at = 2 * $trip * intdiv(1797300000000, 2 * $trip) + $trip - $ship['phase'] - 85000;
        $before = Shipping::pose($lane, $ship, $at);
        $observer = new Pose($before['x'], $before['z'], 0, 0);
        $cell = $container->get(WeatherRegions::class)->catalogue()->regionForScene('sea:mediterranean', $before['x'], $before['z']);
        $store = $container->get(WeatherStore::class);
        foreach (['storm', 'breeze'] as $i => $state) {
            $ms = $at + 1800000 * $i;
            $store->publish(['provider' => 'fixture', 'startedAtMs' => $ms, 'nextRefreshDueMs' => $ms + 1800000, 'fresh' => 1, 'stale' => 0, 'fallback' => 0, 'error' => null], $ms, [[
                'region_id' => $cell, 'observed_at_ms' => $ms, 'fetched_at_ms' => $ms, 'wind_from_deg' => fmod($before['heading'] + 180, 360),
                'wind_speed_ms' => $i ? 8.0 : 16.0, 'gust_ms' => null, 'sea_state' => $state, 'cloud_cover' => null, 'precipitation_mm' => null, 'source' => 'fixture', 'stale' => false,
            ]]);
        }
        $contacts = $shipping->nearbyFleet($observer, $at + 120000, true);
        $heldPlan = array_values(array_filter($contacts, static fn (array $c): bool => 1 === $c['ship']['id']))[0]['plan'];
        self::assertSame(0, $heldPlan['pace'] ?? null);
        self::assertSame($at, $heldPlan['sampleMs'] ?? null, 'The plan is tied to the publication, so it stays the same from poll to poll.');
        self::assertSame($heldPlan, array_values(array_filter($shipping->nearbyFleet($observer, $at + 123000, true), static fn (array $c): bool => 1 === $c['ship']['id']))[0]['plan']);
        $stops = Shipping::stops($lane);
        foreach ([120000, 1740000] as $later) {
            // On its own clock the held ship would have called and left again.
            self::assertNotSame($stops[Shipping::leg($stops, $at - $before['startMs'])]['port'], $stops[Shipping::leg($stops, $at + $later - $before['startMs'])]['port']);
            self::assertSame($at - $before['startMs'], Shipping::sailed($heldPlan, $at + $later), 'A hail names the port the held ship really left.');
        }
        $held = $shipping->position($lane, $ship, $at + 120000);
        self::assertSame(0, $held['pace'] ?? null);
        self::assertSame($before['x'], $held['x']);
        self::assertSame($before['z'], $held['z']);
        self::assertSame($before['startMs'], $held['departedAt'] ?? null);
        $arrival = $at + 1800000 + 50000;
        $clocks = $shipping->clocks([0], $at, $arrival);
        self::assertSame($arrival, $clocks['1/0']->crossing($at + 60000));
        self::assertSame(0, PortArrivals::count([$lane], [$ship], $at, $arrival - 1, $clocks)[$lane['b']]);
        self::assertSame(1, PortArrivals::count([$lane], [$ship], $at, $arrival, $clocks)[$lane['b']]);
        $calls = $shipping->streams([$lane['b']], $at, $arrival)[$lane['b']][$lane['outbound']];
        $carrier = $calls[0][8] ?? null;
        self::assertNotNull($carrier);
        self::assertSame($arrival, $carrier->crossing($at + 60000));
        $shipping->prepare([0], $arrival);
        $moored = $shipping->position($lane, $ship, $arrival);
        self::assertSame(0.0, $moored['knots']);
        self::assertSame(120, $moored['pace'] ?? null);
        $outbound = $shipping->position($lane, $ship, $arrival + 30000);
        self::assertSame($arrival + 20834, $outbound['departedAt'] ?? null);
        self::assertSame($lane['b'], $stops[Shipping::leg($stops, Shipping::sailed($outbound, $arrival + 30000))]['port']);
    }
}
