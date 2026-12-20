<?php

declare(strict_types=1);

namespace App\Kraken;

use App\Movement\Plan;
use App\Movement\Pose;

/** @phpstan-import-type Window from Schedule */
final class Attack
{
    public function __construct(
        public string $kind,
        public float $x,
        public float $z,
        public float $bearing,
        public float $targetX,
        public float $targetZ,
        public int $radiusM,
        public int $damage,
        public int $startsMs,
        public int $warnMs,
        public int $impactMs,
        public int $exposedMs,
        public int $diveMs,
        public int $nextMs,
        public float $pace,
        public bool $furious,
        public bool $resolved = false,
        public int $brokenMs = 0,
    ) {
    }

    /** @param Window $area
     * @param list<Plan> $fleet
     */
    public static function breach(Schedule $rules, array $area, int $wave, Pose $target, int $start, int $strength, array $fleet = []): self
    {
        $kind = ['slam', 'grab', 'dive'][($wave - 1) % 3];
        $attack = $rules->fight['attacks'][$kind];
        $fury = $rules->fight['fury'];
        $furious = $strength <= $rules->fight['strength'] * $fury['threshold'];
        $slot = intdiv($area['startsMs'], $rules->rules['periodMs']);
        $draw = static fn (int $salt): float => crc32($slot.'.'.$wave.'.'.$salt) / 4294967296;
        $side = 1 === $wave || $draw(1) < 0.5 ? 1 : -1;
        $heading = $target->h + $side * (1 === $wave ? M_PI_2 : 0.68 + $draw(2) * 0.97);
        $lead = min(90, $target->v * $rules->groundScale * 9);
        $cx = $target->x + $lead * sin($target->h);
        $cz = $target->z + $lead * cos($target->h);
        $nearRim = hypot($cx + 42 * sin($heading) - $area['x'], $cz + 42 * cos($heading) - $area['z']) > $area['radiusM'] - 12;
        if ($nearRim) {
            $heading = atan2($area['x'] - $target->x, $area['z'] - $target->z) + $side * 0.68;
            $cx = $target->x;
            $cz = $target->z;
        }
        [$x, $z, $heading] = self::openWater($area, $start, $cx, $cz, $heading, $nearRim, $fleet, $rules->fight['clearanceM']);
        $action = $rules->fight['choreography'];
        $wrist = $action['wrist'];
        $dive = 'dive' === $kind;
        $tx = $dive ? $x : $x + $wrist['x'] * cos($heading) + $wrist['z'] * sin($heading);
        $tz = $dive ? $z : $z - $wrist['x'] * sin($heading) + $wrist['z'] * cos($heading);
        $pace = 1 === $wave ? 1 : ($furious ? 1.06 : 0.91) + 0.12 * $draw(3);
        $at = static fn (int $ms): int => $start + (int) round($ms / $pace);
        $impact = $at($dive ? $action['plungeMs'] : $action['impactMs']);
        $warn = $impact - 1000 * ($attack['warningSec'] - ($furious ? $fury['shorterWarningSec'] : 0));

        return new self($kind, $x, $z, $heading, $tx, $tz, $attack['radiusM'], $attack['damage'] + ($furious ? $fury['extraDamage'] : 0),
            $start, $warn, $impact, $at($action['exposedMs']), $at($action['diveMs']), $at($action['cycleMs']), $pace, $furious);
    }

    public function threatened(Pose $pose): bool
    {
        return hypot($pose->x - $this->targetX, $pose->z - $this->targetZ) <= $this->radiusM;
    }

    /**
     * Prefer the chosen broadside, then the opposite beam. If both are occupied,
     * fan out around the target until the mantle can rise clear of the fleet.
     * Once signalled, this position will not change with subsequent helm orders.
     *
     * @param Window     $area
     * @param list<Plan> $fleet
     *
     * @return array{float,float,float}
     */
    private static function openWater(array $area, int $start, float $cx, float $cz, float $heading, bool $nearRim, array $fleet, int $clearance): array
    {
        $poses = [];
        foreach ($fleet as $plan) {
            foreach ([0, 4000, 8000] as $ms) {
                $poses[] = $plan->evaluate($start + $ms);
            }
        }
        $best = [$cx, $cz, $heading];
        $room = -1.0;
        foreach ($nearRim ? [58, 76] : [42, 58, 76] as $reach) {
            foreach ([0, 12, 1, -1, 2, -2, 3, -3, 4, -4, 5, -5, 6, -6, 8, -8, 10, -10] as $step) {
                $bearing = $heading + $step * M_PI / 12;
                $u = $cx + $reach * sin($bearing);
                $v = $cz + $reach * cos($bearing);
                if (hypot($u - $area['x'], $v - $area['z']) > $area['radiusM'] - 12) {
                    continue;
                }
                $gap = INF;
                foreach ($poses as $p) {
                    $gap = min($gap, hypot($u - $p->x, $v - $p->z));
                }
                if ($gap >= $clearance + 6) {
                    return [$u, $v, $bearing];
                }
                if ($gap > $room) {
                    $room = $gap;
                    $best = [$u, $v, $bearing];
                }
            }
        }

        return $best;
    }
}
