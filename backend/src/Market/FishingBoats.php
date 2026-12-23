<?php

declare(strict_types=1);

namespace App\Market;

use App\Movement\MovementData;
use App\Movement\Pose;
use App\World\SharedData;

/**
 * Independent of merchant calls and player nets. Stock lands at the first bell after return.
 *
 * @phpstan-import-type FishingGround from MovementData
 */
final class FishingBoats
{
    /** A departure is announced this long before, so the boat leaves on time between two polls. */
    private const LEAD_MS = 15000;

    /** @var array<string,array{period:int,phase:int,legSec:int,ground:string,paths:non-empty-list<non-empty-list<array{int,int}>>}> */
    private array $boats;
    /** @var array<string,FishingGround|null> */
    private array $marks = [];
    private int $tickMs;

    public function __construct(string $sharedDataDir, private readonly MovementData $data)
    {
        $this->tickMs = 1000 * SharedData::json($sharedDataDir.'/economy/coastal-markets.json')['tickSeconds'];
        $this->boats = SharedData::json($sharedDataDir.'/world/mediterranean/fishing-boats.json');
    }

    public function serves(string $port): bool
    {
        return isset($this->boats[$port]);
    }

    /** @param callable(int):int|null $weather */
    public function landing(string $port, int $tick, int $returnMs, ?callable $weather = null): int
    {
        $boat = $this->boats[$port] ?? null;
        if (!$boat) {
            return 0;
        }
        if (!$weather) {
            return $this->trip($port, $tick, null)['units'] ?? 0;
        }
        $next = $tick + (($boat['phase'] - $tick) % $boat['period'] + $boat['period']) % $boat['period'];
        $units = 0;
        foreach ([$next - $boat['period'], $next] as $slot) {
            $trip = $this->trip($port, $slot, $weather);
            if ($trip && $trip['return'] > $returnMs - $this->tickMs && $trip['return'] <= $returnMs) {
                $units += $trip['units'];
            }
        }

        return $units;
    }

    /** @return list<array{port:string,tick:int,legMs:int}> */
    public function nearby(Pose $pose, int $now, SupplyWeather $weather): array
    {
        $near = [];
        foreach ($this->boats as $port => $boat) {
            [$x, $z] = $boat['paths'][0][0];
            if (hypot($pose->x - $x, $pose->z - $z) <= 6500 + 5 * $boat['legSec']) {
                $near[] = $port;
            }
        }
        $forecasts = $weather->departures($near, $now, 86400000);
        $plans = [];
        foreach ($near as $port) {
            $boat = $this->boats[$port];
            $next = $boat['phase'] + (int) ceil(($now / $this->tickMs - $boat['phase']) / $boat['period']) * $boat['period'];
            foreach ([$next - $boat['period'], $next] as $tick) {
                $trip = $this->trip($port, $tick, $forecasts[$port] ?? null);
                if ($trip && $trip['departure'] <= $now + self::LEAD_MS && $now < $trip['return']) {
                    $plans[] = ['port' => $port, 'tick' => $tick, 'legMs' => $trip['leg']];
                }
            }
        }

        return $plans;
    }

    /** @param callable(int):int|null $weather
     * @return array{departure:int,leg:int,return:int,units:int}|null
     */
    public function trip(string $port, int $tick, ?callable $weather): ?array
    {
        $boat = $this->boats[$port] ?? null;
        if (!$boat || ($tick - $boat['phase']) % $boat['period']) {
            return null;
        }
        $leg = $boat['legSec'] * 1000;
        $soak = $this->data->fishing()['maxCastSec'] * 1000;
        $departure = $tick * $this->tickMs - 2 * $leg - $soak;
        $pace = $weather ? $weather($departure) : 100;
        if (!$pace || $departure < 0) {
            return null;
        }
        // In light airs reserve two consecutive slots. A double trip can only
        // start on an even slot, so a reconnect never needs an unbounded replay.
        if ($weather && intdiv($tick - $boat['phase'], $boat['period']) % 2) {
            $previous = $weather($departure - $boat['period'] * $this->tickMs);
            if ($pace < 100 || ($previous > 0 && $previous < 100)) {
                return null;
            }
        }
        $leg = (int) ceil($leg * 100 / $pace);
        $cast = $departure + $leg;
        $mark = intdiv($departure, 86400000) % count($boat['paths']);
        $path = $boat['paths'][$mark];
        [$x, $z] = $path[array_key_last($path)];
        $ground = $this->marks[$port.'/'.$mark] ??= $this->data->fishingGroundAt(new Pose($x, $z, 0, 0), $port, $departure);
        if (!$ground || $ground['id'] !== $boat['ground'] || !$this->data->isLampOpen($ground, $cast)) {
            return null;
        }

        return ['departure' => $departure, 'leg' => $leg, 'return' => $cast + $soak + $leg,
            'units' => $this->data->catchUnits($ground, $soak, $this->data->feedingBout($ground, $cast))];
    }
}
