<?php

declare(strict_types=1);

namespace App\Movement;

use App\Weather\WeatherRegions;
use App\Weather\WeatherStore;

/**
 * @phpstan-import-type SnapshotRow from WeatherStore
 * @phpstan-import-type Vessel from MerchantFleet
 * @phpstan-import-type Lane from Shipping
 * @phpstan-import-type State from FleetArchive
 */
final class FleetWeather
{
    public function __construct(private readonly Shipping $shipping, private readonly FleetArchive $archive, private readonly MerchantFleet $fleet, private readonly WeatherRegions $regions)
    {
    }

    /** Speed made good along the surveyed lane, including time lost tacking. */
    public static function pace(string $sea, ?float $from, float $speed, float $heading, bool $patrol = false): int
    {
        if ('storm' === $sea) {
            return 0;
        }
        if ($speed < 1.5 || 'calm' === $sea) {
            return 40;
        }
        $wind = null === $from ? 0 : cos(deg2rad($from - $heading));
        $rate = $wind > 0.707 ? 55 : ($wind > 0.25 ? 85 : ($wind < -0.5 ? 120 : 110));
        if ('rough' === $sea) {
            return intdiv($rate * ($patrol ? 50 : 65), 100);
        }

        return $rate;
    }

    /** @param Lane $lane
     * @param Vessel     $ship
     * @param State|null $state
     *
     * @return array{int,int,int} progress, current pace, departure in UTC
     */
    public static function sample(array $lane, array $ship, int $now, int $at, ?array $state): array
    {
        if (!$state || $ship['revision'] !== $state[3] || $now < $at) {
            $state = [$now, 100, 0, $ship['revision']];
            $at = $now;
        }
        [$anchor, $rate, $departure] = $state;
        $progress = $anchor + PassageClock::advance($now - $at, $rate);
        $elapsed = ($progress + $ship['phase']) % (2 * $lane['trip']);
        $start = $progress - $elapsed;
        if (isset($lane['stops'])) {
            $start += $lane['stops'][Shipping::leg($lane['stops'], $elapsed)]['departMs'];
        } elseif ($elapsed >= $lane['trip']) {
            $start += $lane['trip'];
        }
        if (!$departure || $start > $anchor) {
            $departure = $start <= $anchor ? $start : $at + PassageClock::elapsed($start - $anchor, $rate);
        }

        return [$progress, $now - $at >= PassageClock::VALID_MS ? 100 : $rate, $departure];
    }

    /** @param list<SnapshotRow> $rows */
    public function publish(int $at, array $rows): void
    {
        $cells = array_column($rows, null, 'region_id');
        $chart = $this->regions->catalogue();
        $lanes = $this->shipping->catalogue();
        $this->archive->load(array_keys($lanes), $at);
        $states = $carriers = $clocks = [];
        foreach ($this->fleet->schedule($lanes) as $ship) {
            $route = $ship['route'];
            $lane = $lanes[$route];
            $block = intdiv($route, FleetArchive::BLOCK);
            $id = $ship['id'];
            [$last, $frame] = $this->archive->frame($route);
            [$progress, , $departure] = self::sample($lane, $ship, $at, $last, $frame[$id] ?? null);
            $pose = Shipping::pose($lane, $ship, $progress);
            $cell = $cells[$chart->regionForScene('sea:mediterranean', $pose['x'], $pose['z'])] ?? null;
            $rate = !$cell || $cell['stale'] || 'fallback' === $cell['source'] ? 100 :
                self::pace($cell['sea_state'], $cell['wind_from_deg'], $cell['wind_speed_ms'], $pose['heading'], 'Pirates' === $ship['faction']);
            $states[$block][$id] = [$progress, $rate, $departure, $ship['revision']];
            if ($ship['trades']) {
                $carriers[$block][] = $id.'/'.$ship['revision'];
                $clocks[$block] = ($clocks[$block] ?? '').pack('JC', $progress, $rate);
            }
        }
        foreach ($states as $block => $ships) {
            $this->archive->save($block, $at, $ships, $carriers[$block] ?? [], $clocks[$block] ?? '');
        }
        $this->archive->compact($at);
    }
}
