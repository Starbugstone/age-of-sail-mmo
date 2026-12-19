<?php

declare(strict_types=1);

namespace App\Movement;

/**
 * @phpstan-type Plot array{x:int,z:int,width:int,depth:int,use?:string}
 * @phpstan-type Canal array{x:int,width:int,bridges:list<array{int,int}>}
 * @phpstan-type Pattern array{name:string,plots:list<Plot>,trees:list<array{int,int}>,fountain:array{int,int},canal?:Canal}
 * @phpstan-type Options array{plan?:string,seed?:int,mirror?:bool,profile?:string}
 */
final readonly class TownDistrict
{
    /** @param list<array{float,float,float,float}> $walls
     * @param list<array{float,float,float}> $circles
     */
    private function __construct(public array $walls, public array $circles)
    {
    }

    public static function forPort(string $sharedDataDir, string $port): self
    {
        /** @var array{plans:list<Pattern>,ports:array<string,Options>,defaultPlans:non-empty-list<string>} $catalogue */
        $catalogue = json_decode((string) file_get_contents($sharedDataDir.'/captain/districts.json'), true, 8, JSON_THROW_ON_ERROR);
        $rotation = $catalogue['defaultPlans'];
        $options = $catalogue['ports'][$port] ?? [];
        if (isset($options['profile'])) {
            /** @var Options $options */
            $options = json_decode((string) file_get_contents($sharedDataDir.'/captain/ports/'.$options['profile'].'.json'), true, 8, JSON_THROW_ON_ERROR);
        }
        $seed = $options['seed'] ?? (int) substr($port, 3);
        $name = $options['plan'] ?? $rotation[$seed % count($rotation)];
        $pattern = array_column($catalogue['plans'], null, 'name')[$name];
        $mirror = $options['mirror'] ?? (1 === intdiv($seed, count($rotation)) % 2);
        $sign = $mirror ? -1 : 1;
        // The browser consumes the same high three bits for each inset in port/district.ts.
        $draw = static function () use (&$seed): int {
            $seed = ($seed * 1664525 + 1013904223) & 0xFFFFFFFF;

            return $seed >> 29;
        };
        $walls = [];
        $circles = [];
        foreach ($pattern['plots'] as $plot) {
            $left = $draw() / 4;
            $right = $draw() / 4;
            $x = $sign * ($plot['x'] + ($left - $right) / 2);
            $z = $plot['z'] + $draw() / 8;
            $half = ($plot['width'] - $left - $right) / 2 + 0.5;
            $walls[] = [$x - $half, $x + $half, $z - 1, $plot['z'] + $plot['depth'] + 0.5];
            if (isset($plot['use']) && 'chapel' !== $plot['use']) {
                $circles[] = [$x + 0.74, $z - 1.75 + 0.34, 0.54];
            }
        }
        if (isset($pattern['canal'])) {
            $canal = $pattern['canal'];
            $left = $sign * $canal['x'] - $canal['width'] / 2 - 0.5;
            $right = $sign * $canal['x'] + $canal['width'] / 2 + 0.5;
            $front = -5.0;
            foreach ($canal['bridges'] as [$start, $end]) {
                $walls[] = [$left, $right, $front, $start + 0.5];
                $front = $end - 0.5;
            }
            $walls[] = [$left, $right, $front, 27.0];
        }
        foreach ($pattern['trees'] as [$x, $z]) {
            $circles[] = [$sign * $x, $z, 1.45];
        }
        [$x, $z] = $pattern['fountain'];
        $circles[] = [$sign * $x, $z, 1.65];

        return new self($walls, $circles);
    }

    public function clear(float $x, float $z, float $dx, float $dz): bool
    {
        if (abs($x + $dx) > 31 || $z + $dz < -4 || $z + $dz > 25.9) {
            return false;
        }
        foreach ($this->walls as [$left, $right, $front, $back]) {
            if (max($z, $z + $dz) <= $front || min($z, $z + $dz) >= $back) {
                continue;
            }
            $at = static fn (float $gate): float => $x + $dx * max(0, min(1, ($gate - $z) / $dz));
            $a = 0.0 === $dz ? $x : $at($front);
            $b = 0.0 === $dz ? $x + $dx : $at($back);
            if (max($a, $b) > $left + 1e-8 && min($a, $b) < $right - 1e-8) {
                return false;
            }
        }
        $lengthSquared = $dx * $dx + $dz * $dz;
        foreach ($this->circles as [$cx, $cz, $radius]) {
            $t = 0.0 === $lengthSquared ? 0 : max(0, min(1, (($cx - $x) * $dx + ($cz - $z) * $dz) / $lengthSquared));
            if (hypot($x + $t * $dx - $cx, $z + $t * $dz - $cz) < $radius) {
                return false;
            }
        }

        return true;
    }
}
