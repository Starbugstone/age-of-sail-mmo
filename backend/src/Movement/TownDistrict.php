<?php

declare(strict_types=1);

namespace App\Movement;

/**
 * @phpstan-type Plot array{x:int,z:int,width:int,depth:int,use?:string}
 * @phpstan-type Pattern array{name:string,plots:list<Plot>,trees:list<array{int,int}>,fountain:array{int,int}}
 * @phpstan-type Options array{plan?:string,seed?:int,mirror?:bool}
 */
final readonly class TownDistrict
{
    /** @param list<array{float,float,float,float}> $walls
     * @param list<array{float,float,float}> $circles
     */
    private function __construct(private array $walls, private array $circles)
    {
    }

    public static function forPort(string $sharedDataDir, string $port): self
    {
        /** @var array{plans:list<Pattern>,ports:array<string,Options>} $catalogue */
        $catalogue = json_decode((string) file_get_contents($sharedDataDir.'/captain/districts.json'), true, 8, JSON_THROW_ON_ERROR);
        $plans = $catalogue['plans'];
        $options = $catalogue['ports'][$port] ?? [];
        $seed = $options['seed'] ?? (int) substr($port, 3);
        $pattern = isset($options['plan']) ? array_column($plans, null, 'name')[$options['plan']] : $plans[$seed % count($plans)];
        $mirror = $options['mirror'] ?? (1 === intdiv($seed, count($plans)) % 2);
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
