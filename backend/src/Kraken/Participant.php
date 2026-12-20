<?php

declare(strict_types=1);

namespace App\Kraken;

use App\Movement\Json;
use App\Movement\Leg;
use App\Movement\Plan;
use App\Movement\Pose;
use App\Shipyard\Guns;
use App\Shipyard\Refits;

/**
 * @phpstan-import-type Window from Schedule
 *
 * @phpstan-type Round array{station:int,damage:int,dueMs:int}
 * @phpstan-type Aim array{side:string,bearing:float,error:float,rangeM:float,bears:bool,exposed:bool,reloadMs:int,rounds:list<Round>}
 */
final class Participant
{
    /** @param array<string,int> $reload
     * @param list<Round> $incoming
     */
    public function __construct(
        public Plan $plan,
        public int $leaseMs,
        public int $refits,
        public int $hull,
        public int $kits,
        public int $reserve = 0,
        public int $fired = 0,
        public int $hits = 0,
        public string $status = 'fighting',
        public int $revision = 1,
        public int $protectedWave = 0,
        public ?int $exitMs = null,
        public int $braceUntilMs = 0,
        public int $braceReadyMs = 0,
        public int $repairMs = 0,
        public int $gripMs = 0,
        public int $lastBlowMs = 0,
        public int $lastLoss = 0,
        public array $reload = [],
        public array $incoming = [],
        public bool $gripPending = false,
        public bool $checkCourse = true,
        public int $closingSeq = 0,
    ) {
    }

    /** @param array<string,mixed> $record */
    public static function restore(array $record): self
    {
        $record['plan'] = Plan::fromArray(Json::arr($record['plan']));

        return new self(...$record);
    }

    public function record(): string
    {
        return json_encode(['plan' => $this->plan->toArray()] + get_object_vars($this), JSON_THROW_ON_ERROR);
    }

    /** @param Window $area */
    public function track(Plan $plan, int $leaseMs, array $area, int $now): void
    {
        $this->leaseMs = $leaseMs;
        $this->plan = $plan;
        $this->exitMs = HuntBoundary::exitMs($area, $plan, $now);
    }

    // Stop the authoritative trajectory immediately, even when it was a different
    // captain's poll that resolved the blow. Only the owner can write the actor row.
    public function grab(int $at, int $until): void
    {
        $this->gripPending = true;
        $this->gripMs = $until;
        $this->exitMs = null;
        $this->plan = $this->heldPlan($this->plan, $at, $this->plan->rev);
    }

    public function heldPlan(Plan $helm, int $at, int $revision): Plan
    {
        $pose = $this->plan->evaluate($at);
        $start = new Pose($pose->x, $pose->z, $pose->h, 0.0);
        $end = max($at, $this->gripMs);
        $legs = $end > $at ? [new Leg($end - $at, 0.0, 0.0, 1.0, 1.0)] : [];

        return new Plan($helm->actorId, $helm->sceneId, $helm->epoch, $revision, $at, $start, $legs, $end, Plan::GRIP, $helm->wind, $helm->intent);
    }

    /** @param Window $area */
    public static function gap(array $area, Pose $pose): float
    {
        return $area['radiusM'] - hypot($pose->x - $area['x'], $pose->z - $area['z']);
    }

    public function busy(int $now): bool
    {
        return $this->braceUntilMs > $now || $this->repairMs > $now || [] !== $this->incoming;
    }

    /** @return Aim */
    public function aim(Schedule $rules, Guns $guns, Attack $pass, int $now, int $ammo): array
    {
        $pose = $this->plan->evaluate($now);
        $range = hypot($pass->x - $pose->x, $pass->z - $pose->z);
        $bearing = atan2($pass->x - $pose->x, $pass->z - $pose->z);
        $port = sin($bearing - $pose->h) < 0;
        $side = $port ? 'port' : 'starboard';
        $offset = $bearing - $pose->h + ($port ? M_PI_2 : -M_PI_2);
        $error = rad2deg(atan2(sin($offset), cos($offset)));
        $bears = abs($error) <= $rules->gunnery['layDegrees'] + rad2deg(atan2(5, $range));
        $rounds = [];
        $next = null;
        $flight = $range / $rules->gunnery['flightMps'];
        foreach (Refits::names($this->refits) as $item) {
            $gun = $guns->gun($item);
            if (!$gun || $range > $gun['rangeM']) {
                continue;
            }
            $station = (int) explode('-', $item)[2];
            $wait = max(0, ($this->reload[$side.$station] ?? 0) - $now);
            $next = null === $next ? $wait : min($next, $wait);
            if ($wait || count($rounds) >= $ammo) {
                continue;
            }
            $due = $now + max(1, (int) ceil(1000 * ($flight + $rules->gunnery['rippleSec'] * count($rounds))));
            $rounds[] = ['station' => $station, 'damage' => $gun['damage'], 'dueMs' => $due];
        }
        $arrival = $rounds ? $rounds[count($rounds) - 1]['dueMs'] : $now + (int) ceil(1000 * $flight);
        $exposed = $now >= $pass->exposedMs && $arrival < $pass->diveMs;

        return ['side' => $side, 'bearing' => $bearing, 'error' => $error, 'rangeM' => $range, 'bears' => $bears, 'exposed' => $exposed, 'reloadMs' => $next ?? -1, 'rounds' => $rounds];
    }

    /** @param Aim $aim */
    public function discharge(Schedule $rules, Guns $guns, array $aim, int $now): int
    {
        $this->incoming = $aim['rounds'];
        $count = count($this->incoming);
        $this->fired += $count;
        $opened = (int) ($count > $this->reserve);
        $this->reserve += $opened * $rules->rules['roundsPerPair'] - $count;
        $stations = array_column($this->incoming, 'station');
        foreach (Refits::names($this->refits) as $item) {
            $gun = $guns->gun($item);
            if ($gun && in_array($station = (int) explode('-', $item)[2], $stations, true)) {
                $this->reload[$aim['side'].$station] = $now + 1000 * $gun['reloadSec'];
            }
        }

        return $opened;
    }
}
