<?php

declare(strict_types=1);

namespace App\Log;

use App\Market\RegionalEvents;
use App\Movement\MovementData;
use App\World\SharedData;

/**
 * The shared wildlife schedule, so the log can confirm a sighting from the ship's own position.
 * Mirrors mediterraneanWildlifeEvents and createSeaSightings (medWildlife.ts), without the common
 * birds: shared/data/captain/log-sightings-parity.json pins both. Pure for a position and a time.
 *
 * @phpstan-type Species array{id:string,tier:string,group:array{min:int,max:int},when:array{seasons:list<string>,dayPhases:list<string>,seaStates:list<string>},sightingRadiusM:int,durationSec?:array{min:int,max:int}}
 */
final class WildlifeSchedule
{
    private const CELL_M = 2400;
    private const ZONE_M = 9600;
    /** Nobody knows a creature from beyond the cells searched around the ship. */
    private const FARTHEST_M = 2600;
    private const CELL_SEC = 900;
    private const ZONE_SEC = 1800;
    private const OPEN = ['striped-dolphin', 'striped-dolphin', 'scopolis-shearwater', 'scopolis-shearwater', 'ocean-sunfish', 'loggerhead-turtle', 'blue-shark', 'northern-gannet'];
    private const COAST = ['bottlenose-dolphin', 'yellow-legged-gull', 'common-tern', 'scopolis-shearwater'];
    private const WHALES = ['fin-whale', 'sperm-whale'];
    private const ALL_YEAR = ['bluefin-tuna', 'fin-whale', 'scopolis-shearwater'];

    /** @var array<string,Species> */
    private array $species = [];
    /** @var array<string,float> */
    private array $visibility = [];

    public function __construct(private readonly string $sharedDataDir, private readonly MovementData $data)
    {
    }

    /** @return list<string> species that a ship here can see now, each once */
    public function near(float $x, float $z, int $ms, string $sea, float $sunHour, int $reachM, int $percent = 100): array
    {
        $this->load();
        if ('storm' === $sea || !isset($this->visibility[$sea])) {
            return [];
        }
        $utc = $ms / 1000;
        $clear = min(1.0, $this->visibility[$sea] / $this->visibility['calm']);
        $when = [$sea, self::dayPhase($sunHour), self::season($ms)];
        $seen = [];
        $spot = function (array $species, float $at, float $away) use (&$seen, $clear, $reachM, $percent): void {
            /** @var Species $species */
            if ('common' !== $species['tier'] && $at <= $species['sightingRadiusM'] * $clear * $percent / 100 && $away <= min(min($species['sightingRadiusM'], $reachM) * $percent / 100, self::FARTHEST_M)) {
                $seen[$species['id']] = true;
            }
        };
        $this->boils($x, $z, $ms, $when, $spot);
        $this->cells($x, $z, $utc, $when, $spot);
        $this->whales($x, $z, $utc, $when, $spot);

        return array_keys($seen);
    }

    /**
     * Tuna feeding on the fishing grounds, while the birds are working.
     *
     * @param array{string,string,string}           $when
     * @param callable(Species, float, float): void $spot
     */
    private function boils(float $x, float $z, int $ms, array $when, callable $spot): void
    {
        $tuna = $this->allowed('bluefin-tuna', $when);
        if (null === $tuna) {
            return;
        }
        $window = intdiv($ms, 1000 * self::CELL_SEC);
        foreach ($this->read('world/mediterranean/fishing-grounds.json')['grounds'] as $g) {
            if ('bluefin-tuna' !== ($g['cueSpeciesId'] ?? null)) {
                continue;
            }
            $dx = $dz = 0.0;
            if (isset($g['from'], $g['to'])) {
                $dx = (float) $g['to']['x'] - $g['from']['x'];
                $dz = (float) $g['to']['z'] - $g['from']['z'];
                $centre = ['x' => floor(($g['from']['x'] + $g['to']['x']) / 2 + 0.5), 'z' => floor(($g['from']['z'] + $g['to']['z']) / 2 + 0.5)];
            } else {
                $centre = $g['spots'][intdiv($ms, 86_400_000) % \count($g['spots'])];
            }
            $length = hypot($dx, $dz);
            if (hypot($x - $centre['x'], $z - $centre['z']) > $length / 2 + $g['radiusM'] + self::FARTHEST_M
                || !$this->data->feedingBout(['id' => $g['id'], 'x' => (float) $centre['x'], 'z' => (float) $centre['z'], 'boutMultiplier' => (float) ($g['boutMultiplier'] ?? 1)], $ms)) {
                continue;
            }
            $half = (int) ceil($length / (2 * 1900));
            for ($i = -$half; $i <= $half; ++$i) {
                $h = RegionalEvents::hash('med/boil/'.$g['id'].'/'.$window.(0 !== $i ? '/'.$i : ''));
                $angle = ($h % 360) * \M_PI / 180;
                $r = min($g['radiusM'] * 0.42, 70 + (($h >> 8) % 110));
                $t = $half > 0 ? $i / (2 * $half) : 0;
                $away = hypot($centre['x'] + $t * $dx + sin($angle) * $r - $x, $centre['z'] + $t * $dz + cos($angle) * $r - $z);
                $spot($tuna, $away, $away);
            }
        }
    }

    /**
     * @param array{string,string,string}           $when
     * @param callable(Species, float, float): void $spot
     */
    private function cells(float $x, float $z, float $utc, array $when, callable $spot): void
    {
        $coast = $this->data->coastGuard();
        $window = (int) floor($utc / self::CELL_SEC);
        for ($cz = (int) floor(($z - 2600) / self::CELL_M); $cz <= (int) floor(($z + 2600) / self::CELL_M); ++$cz) {
            for ($cx = (int) floor(($x - 2600) / self::CELL_M); $cx <= (int) floor(($x + 2600) / self::CELL_M); ++$cx) {
                $draw = static fn (int $n): int => RegionalEvents::hash("med/cell/$cx/$cz/$window/$n");
                if ($draw(0) % 100 >= 55) {
                    continue;
                }
                $ax = ($cx + 0.18 + ($draw(1) % 64) / 100) * self::CELL_M;
                $az = ($cz + 0.18 + ($draw(2) % 64) / 100) * self::CELL_M;
                $room = $coast->onLand($ax, $az) ? 0.0 : $coast->clearance($ax, $az, 512);
                if ($room < 140) {
                    continue;
                }
                $species = $this->pick($room >= 420 ? self::OPEN : self::COAST, $draw(3), $when);
                if (null === $species) {
                    continue;
                }
                $start = $window * self::CELL_SEC + ($draw(4) % 240);
                $lasts = isset($species['durationSec']) ? $species['durationSec']['min'] + ($draw(5) % ($species['durationSec']['max'] - $species['durationSec']['min'] + 1)) : self::CELL_SEC;
                $end = min($start + $lasts, ($window + 1) * self::CELL_SEC + 120);
                if ($utc < $start || $utc >= $end) {
                    continue;
                }
                $bearing = ($draw(7) % 360) * \M_PI / 180;
                $travel = str_contains($species['id'], 'dolphin') || str_contains($species['id'], 'shearwater') ? 900 : 320;
                $tx = $ax + sin($bearing) * $travel;
                $tz = $az + cos($bearing) * $travel;
                if ($coast->onLand($tx, $tz)) {
                    $turn = ($utc - $start) * 2 * \M_PI / 90;
                    $away = hypot($ax + 80 * sin($turn) - $x, $az + 80 * cos($turn) - $z);
                } else {
                    $t = min(1.0, ($utc - $start) / max(60, $end - $start));
                    $away = hypot($ax + ($tx - $ax) * $t - $x, $az + ($tz - $az) * $t - $z);
                }
                $spot($species, $away, $away);
            }
        }
    }

    /**
     * @param array{string,string,string}           $when
     * @param callable(Species, float, float): void $spot
     */
    private function whales(float $x, float $z, float $utc, array $when, callable $spot): void
    {
        $coast = $this->data->coastGuard();
        $window = (int) floor($utc / self::ZONE_SEC);
        for ($zz = (int) floor(($z - 3200) / self::ZONE_M); $zz <= (int) floor(($z + 3200) / self::ZONE_M); ++$zz) {
            for ($zx = (int) floor(($x - 3200) / self::ZONE_M); $zx <= (int) floor(($x + 3200) / self::ZONE_M); ++$zx) {
                $draw = static fn (int $n): int => RegionalEvents::hash("med/zone/$zx/$zz/$window/$n");
                if ($draw(0) % 100 >= 28) {
                    continue;
                }
                $ax = ($zx + 0.25 + ($draw(1) % 50) / 100) * self::ZONE_M;
                $az = ($zz + 0.25 + ($draw(2) % 50) / 100) * self::ZONE_M;
                if ($coast->onLand($ax, $az) || $coast->clearance($ax, $az, 512) < 480) {
                    continue;
                }
                $species = $this->pick(self::WHALES, $draw(3), $when);
                if (null === $species) {
                    continue;
                }
                $start = $window * self::ZONE_SEC + ($draw(4) % 400);
                $end = $start + (isset($species['durationSec']) ? $species['durationSec']['min'] + ($draw(5) % ($species['durationSec']['max'] - $species['durationSec']['min'] + 1)) : 360);
                if ($utc < $start || $utc >= $end) {
                    continue;
                }
                $turn = ($utc - $start) * 2 * \M_PI / 180;
                $spot($species, hypot($ax - $x, $az - $z), hypot($ax + 180 * sin($turn) - $x, $az + 180 * cos($turn) - $z));
            }
        }
    }

    /**
     * @param list<string>                $ids
     * @param array{string,string,string} $when
     *
     * @return Species|null
     */
    private function pick(array $ids, int $roll, array $when): ?array
    {
        $allowed = [];
        foreach ($ids as $id) {
            $species = $this->allowed($id, $when);
            if (null !== $species) {
                $allowed[] = $species;
            }
        }

        return [] === $allowed ? null : $allowed[$roll % \count($allowed)];
    }

    /**
     * @param array{string,string,string} $when sea state, day phase, season
     *
     * @return Species|null
     */
    private function allowed(string $id, array $when): ?array
    {
        $species = $this->species[$id] ?? null;
        [$sea, $phase, $season] = $when;
        if (null === $species || !\in_array($sea, $species['when']['seaStates'], true) || !\in_array($phase, $species['when']['dayPhases'], true)) {
            return null;
        }

        return \in_array($season, $species['when']['seasons'], true) || \in_array($id, self::ALL_YEAR, true) ? $species : null;
    }

    private static function dayPhase(float $hour): string
    {
        return match (true) {
            $hour >= 5 && $hour < 7 => 'dawn',
            $hour >= 7 && $hour < 18 => 'day',
            $hour >= 18 && $hour < 20 => 'dusk',
            default => 'night',
        };
    }

    private static function season(int $ms): string
    {
        return ['winter', 'spring', 'summer', 'autumn'][intdiv((int) gmdate('n', intdiv($ms, 1000)) % 12, 3)];
    }

    private function load(): void
    {
        if ([] !== $this->species) {
            return;
        }
        $this->species = array_column($this->read('wildlife/species.json')['species'], null, 'id');
        $this->visibility = array_map(static fn (array $preset): float => (float) $preset['visibilityM'], $this->read('ocean/weather.json')['presets']);
    }

    /** @return array<string,mixed> */
    private function read(string $file): array
    {
        return SharedData::json($this->sharedDataDir.'/'.$file);
    }
}
