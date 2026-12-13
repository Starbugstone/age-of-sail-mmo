<?php

declare(strict_types=1);

namespace App\Movement;

/**
 * Even-odd point-in-polygon test against the chart coastline rings, plus a margin inside the
 * chart bounds. Each ring keeps its bounding box and its edges bucketed by z band, so a query
 * only tests the edges that cross its z.
 *
 * @phpstan-type Ring array{minX: float, maxX: float, minZ: float, maxZ: float, bandM: float, bands: array<int, list<array{float, float, float, float}>>}
 */
final class CoastGuard
{
    public const COAST = 'coast';
    public const EDGE = 'edge';

    private const BANDS = 64;

    /** @var list<Ring> */
    private readonly array $rings;

    /**
     * @param list<list<array{float, float}>>                           $rings  open or closed [x, z] rings
     * @param array{minX: float, maxX: float, minZ: float, maxZ: float} $bounds
     */
    public function __construct(array $rings, private readonly array $bounds, private readonly float $edgeMarginM)
    {
        $this->rings = array_values(array_map(self::index(...), array_filter($rings, static fn (array $r): bool => \count($r) >= 3)));
    }

    /** Returns 'coast', 'edge' or null when the point is open water. */
    public function check(float $x, float $z): ?string
    {
        $b = $this->bounds;
        $m = $this->edgeMarginM;
        if ($x < $b['minX'] + $m || $x > $b['maxX'] - $m || $z < $b['minZ'] + $m || $z > $b['maxZ'] - $m) {
            return self::EDGE;
        }

        return $this->onLand($x, $z) ? self::COAST : null;
    }

    public function onLand(float $x, float $z): bool
    {
        foreach ($this->rings as $ring) {
            if ($x < $ring['minX'] || $x > $ring['maxX'] || $z < $ring['minZ'] || $z > $ring['maxZ']) {
                continue;
            }
            $band = min(self::BANDS - 1, (int) (($z - $ring['minZ']) / $ring['bandM']));
            $inside = false;
            foreach ($ring['bands'][$band] ?? [] as [$x1, $z1, $x2, $z2]) {
                if (($z1 > $z) !== ($z2 > $z) && $x < $x1 + ($z - $z1) * ($x2 - $x1) / ($z2 - $z1)) {
                    $inside = !$inside;
                }
            }
            if ($inside) {
                return true;
            }
        }

        return false;
    }

    /**
     * @param list<array{float, float}> $points
     *
     * @return Ring
     */
    private static function index(array $points): array
    {
        $minX = $minZ = \INF;
        $maxX = $maxZ = -\INF;
        foreach ($points as [$x, $z]) {
            $minX = min($minX, $x);
            $maxX = max($maxX, $x);
            $minZ = min($minZ, $z);
            $maxZ = max($maxZ, $z);
        }
        $bandM = max(1e-9, ($maxZ - $minZ) / self::BANDS);
        $bands = [];
        $n = \count($points);
        for ($i = 0; $i < $n; ++$i) {
            [$x1, $z1] = $points[$i];
            [$x2, $z2] = $points[($i + 1) % $n];
            if ($z1 === $z2) {
                continue;
            }
            $from = min(self::BANDS - 1, (int) ((min($z1, $z2) - $minZ) / $bandM));
            $to = min(self::BANDS - 1, (int) ((max($z1, $z2) - $minZ) / $bandM));
            for ($k = $from; $k <= $to; ++$k) {
                $bands[$k][] = [$x1, $z1, $x2, $z2];
            }
        }

        return ['minX' => $minX, 'maxX' => $maxX, 'minZ' => $minZ, 'maxZ' => $maxZ, 'bandM' => $bandM, 'bands' => $bands];
    }
}
