<?php

declare(strict_types=1);

namespace App\Tests\Functional;

use App\Market\MarketBook;
use App\Market\PortNews;
use App\Movement\MerchantFleet;
use App\Movement\Shipping;
use App\Weather\WeatherRegions;
use App\Weather\WeatherStore;

final class PortNewsTest extends WebCase
{
    private const HOME = 'gn-3164603';
    private const NOW = 1797163200000;

    public function testUnservedPortHasNoInboundOrOverdueCarriers(): void
    {
        $news = static::getContainer()->get(PortNews::class);
        $quiet = $news->issue('gn-3183284', (int) $this->user('Alghero visitor')->getId(), self::NOW);
        self::assertSame([], $quiet['arrivals']);
        self::assertNull($quiet['overdue']);
    }

    public function testWeatherHoldsActualIncomingCargoAndLateNewsEndsOnArrival(): void
    {
        $container = static::getContainer();
        $news = $container->get(PortNews::class);
        $lanes = $container->get(Shipping::class)->callingAt(self::HOME);
        $ship = $container->get(MerchantFleet::class)->generated(563, 0, $lanes[563]);
        $lane = $lanes[563];
        $cycle = 2 * $lane['trip'];
        // Actual grain carrier, one minute short of its Venice dwell.
        $at = intdiv(self::NOW, $cycle) * $cycle + $lane['trip'] - 85000 - $ship['phase'];
        $pose = Shipping::pose($lane, $ship, $at);
        $cell = $container->get(WeatherRegions::class)->catalogue()->regionForScene('sea:mediterranean', $pose['x'], $pose['z']);
        $user = (int) $this->user('Storm watcher')->getId();
        $ordinary = $news->issue(self::HOME, $user, $at);
        self::assertNull($ordinary['overdue']);
        self::assertContains($ship['name'], array_column($ordinary['arrivals'], 'ship'));
        self::assertContains($at + 60000, array_column($ordinary['arrivals'], 'dueAt'));
        $store = $container->get(WeatherStore::class);
        foreach (['storm', 'breeze'] as $i => $state) {
            $ms = $at + 1800000 * $i;
            $store->publish(['provider' => 'fixture', 'startedAtMs' => $ms, 'nextRefreshDueMs' => $ms + 1800000, 'fresh' => 1, 'stale' => 0, 'fallback' => 0, 'error' => null], $ms, [[
                'region_id' => $cell, 'observed_at_ms' => $ms, 'fetched_at_ms' => $ms, 'wind_from_deg' => fmod($pose['heading'] + 180, 360),
                'wind_speed_ms' => $i ? 8.0 : 16.0, 'gust_ms' => null, 'sea_state' => $state, 'cloud_cover' => null, 'precipitation_mm' => null, 'source' => 'open-meteo', 'stale' => false,
            ]]);
        }
        $storm = $news->issue(self::HOME, $user, $at + 1200000);
        self::assertSame($at, $storm['storms'][0]['observedAt']);
        self::assertSame('CC BY 4.0', $storm['storms'][0]['attribution']['licence'] ?? null);
        self::assertSame($ship['name'], $storm['overdue']['ship'] ?? null);
        self::assertSame('grain', $storm['overdue']['good']);
        self::assertTrue($storm['overdue']['held']);
        self::assertNotContains($ship['name'], array_column($storm['arrivals'], 'ship'));
        $cleared = $news->issue(self::HOME, $user, $at + 1800000);
        self::assertSame([], $cleared['storms']);
        self::assertSame($at + 1850000, $cleared['overdue']['dueAt'] ?? null);
        self::assertSame($at + 60000, $cleared['overdue']['ordinaryDueAt']);
        self::assertNotSame($ship['name'], $news->issue(self::HOME, $user, $at + 1850000)['overdue']['ship'] ?? null);
    }

    public function testReliefNewsIsLocalDatedAnonymousAndLimitedToKnownPorts(): void
    {
        $news = static::getContainer()->get(PortNews::class);
        $book = static::getContainer()->get(MarketBook::class);
        $known = (int) $this->user('Local merchant')->getId();
        $other = (int) $this->user('Visitor')->getId();
        $port = 'gn-3181402';
        $book->observe($known, $port, self::NOW - 1000);
        $entry = $book->entries($known);
        $this->db()->insert('port_stock', ['settlement_id' => $port, 'commodity_id' => 'grain', 'units' => 50, 'tick' => 998000, 'relief_at_ms' => self::NOW]);
        self::assertSame([], $news->issue(self::HOME, $known, self::NOW - 1)['relief']);
        $expected = [['port' => $port, 'good' => 'grain', 'observedAt' => self::NOW]];
        self::assertSame($expected, $news->issue(self::HOME, $known, self::NOW)['relief']);
        self::assertSame($expected, $news->issue($port, $other, self::NOW)['relief']);
        self::assertSame([], $news->issue(self::HOME, $other, self::NOW)['relief']);
        self::assertSame([], $news->issue(self::HOME, $known, self::NOW + 86400000)['relief']);
        self::assertSame($entry, $book->entries($known));
        self::assertSame([], $book->entries($other));
    }
}
