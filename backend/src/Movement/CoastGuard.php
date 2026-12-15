<?php

declare(strict_types=1);

namespace App\Movement;

/**
 * The generator buckets the exact sailing edges by northing. Each request
 * reads only the 512 m bands touched by the plan. Rings are disjoint.
 */
final class CoastGuard
{
    public const COAST = 'coast';
    public const EDGE = 'edge';
    private const SIZE = 512;
    private const HALF = 2048;

    /** @var array<int, list<array{int,int,int,int}>> */
    private array $bands = [];
    /** @var array<string, list<array{int,int,int,int}>> */
    private array $cells = [];

    /** @param array{minX: float, maxX: float, minZ: float, maxZ: float} $bounds */
    public function __construct(private readonly string $index, private readonly array $bounds, private readonly float $edgeMarginM)
    {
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

    /** Distance from (x, z) to the edge of the chart less edgeMarginM; negative outside it. */
    public function edgeRoom(float $x, float $z): float
    {
        $b = $this->bounds;
        $m = $this->edgeMarginM;

        return min($x - $b['minX'] - $m, $b['maxX'] - $m - $x, $z - $b['minZ'] - $m, $b['maxZ'] - $m - $z);
    }

    /** Same short look-ahead as inChannel in the visual pilot. This affects speed, never permission to cross a bank. */
    public function inChannel(float $x, float $z, float $toX, float $toZ, Tuning $tuning): bool
    {
        $dx = $toX - $x;
        $dz = $toZ - $z;
        $distance = hypot($dx, $dz);
        $reach = min($tuning->channelLookAheadM, $distance);
        $margin = $tuning->channelShoreM;
        $room = $this->clearance($x, $z, $margin + $reach);
        if ($room < $margin || $room >= $margin + $reach) {
            return $room < $margin;
        }
        $count = (int) ceil($reach / $margin);
        for ($i = 1; $i <= $count; ++$i) {
            $f = $i * $reach / ($count * $distance);
            if ($this->clearance($x + $dx * $f, $z + $dz * $f, $margin) < $margin) {
                return true;
            }
        }

        return false;
    }

    /** Distance to the nearest shoreline, capped at the requested search radius. */
    public function clearance(float $x, float $z, float $radius): float
    {
        $best = $radius ** 2;
        if ($radius <= self::SIZE) {
            return sqrt(self::nearest($this->nearby($x, $z), $x, $z, $radius, $best));
        }
        $end = (int) floor(($z + $radius) / self::SIZE);
        for ($i = (int) floor(($z - $radius) / self::SIZE); $i <= $end; ++$i) {
            $best = self::nearest($this->band($i), $x, $z, $radius, $best);
        }

        return sqrt($best);
    }

    /**
     * The channel pilot probes the same short stretch many times. A one-cell border
     * contains every edge within SIZE metres of any point in this cell.
     *
     * @return list<array{int,int,int,int}>
     */
    private function nearby(float $x, float $z): array
    {
        $col = (int) floor($x / self::SIZE);
        $row = (int) floor($z / self::SIZE);
        $key = $col.':'.$row;
        if (isset($this->cells[$key])) {
            return $this->cells[$key];
        }
        $left = ($col - 1) * self::SIZE;
        $right = ($col + 2) * self::SIZE;
        $edges = [];
        for ($i = $row - 1; $i <= $row + 1; ++$i) {
            foreach ($this->band($i) as $edge) {
                if (max($edge[0], $edge[2]) >= $left && min($edge[0], $edge[2]) <= $right) {
                    $edges[] = $edge;
                }
            }
        }
        if (\count($this->cells) >= 16) {
            $this->cells = [];
        }

        return $this->cells[$key] = $edges;
    }

    /** @param list<array{int,int,int,int}> $edges */
    private static function nearest(array $edges, float $x, float $z, float $radius, float $best): float
    {
        foreach ($edges as [$ax, $az, $bx, $bz]) {
            if ($x + $radius < min($ax, $bx) || $x - $radius > max($ax, $bx)) {
                continue;
            }
            $dx = $bx - $ax;
            $dz = $bz - $az;
            if (0 === $dx && 0 === $dz) {
                continue;
            }
            $t = min(1.0, max(0.0, (($x - $ax) * $dx + ($z - $az) * $dz) / ($dx ** 2 + $dz ** 2)));
            $best = min($best, ($x - $ax - $t * $dx) ** 2 + ($z - $az - $t * $dz) ** 2);
        }

        return $best;
    }

    public function onLand(float $x, float $z): bool
    {
        $inside = false;
        foreach ($this->band((int) floor($z / self::SIZE)) as [$x1, $z1, $x2, $z2]) {
            if (($z1 > $z) !== ($z2 > $z) && $x < $x1 + ($z - $z1) * ($x2 - $x1) / ($z2 - $z1)) {
                $inside = !$inside;
            }
        }

        return $inside;
    }

    /** @return list<array{int,int,int,int}> */
    private function band(int $i): array
    {
        if (isset($this->bands[$i])) {
            return $this->bands[$i];
        }
        if ($i < -self::HALF || $i >= self::HALF) {
            return [];
        }
        // Each pair of consecutive little-endian offsets delimits one compressed band.
        $header = file_get_contents($this->index, false, null, 4 * ($i + self::HALF), 8);
        if (false === $header || 8 !== \strlen($header)) {
            throw new \UnexpectedValueException('Missing shoreline index.');
        }
        $offsets = unpack('Vstart/Vend', $header);
        $size = false === $offsets ? -1 : (int) $offsets['end'] - (int) $offsets['start'];
        if (false === $offsets || $size < 0 || $size > 1024 * 1024) {
            throw new \UnexpectedValueException('Invalid shoreline offsets.');
        }
        if (\count($this->bands) >= 16) {
            $this->bands = [];
        }
        if (0 === $size) {
            return $this->bands[$i] = [];
        }
        $data = file_get_contents($this->index, false, null, (int) $offsets['start'], $size);
        $raw = false === $data ? false : gzuncompress($data, 1024 * 1024);
        if (false === $raw || 0 !== \strlen($raw) % 16 || false === ($values = unpack('V*', $raw))) {
            throw new \UnexpectedValueException('Invalid shoreline band.');
        }
        $edges = [];
        $signed = static fn (int $n): int => $n > 0x7FFFFFFF ? $n - 4294967296 : $n;
        for ($k = 1, $n = \count($values); $k <= $n; $k += 4) {
            $edges[] = [$signed($values[$k]), $signed($values[$k + 1]), $signed($values[$k + 2]), $signed($values[$k + 3])];
        }

        return $this->bands[$i] = $edges;
    }
}
