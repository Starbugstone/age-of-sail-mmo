<?php

declare(strict_types=1);

namespace App\Movement;

/**
 * A ship pose in world metres (+x east, +z north), heading in radians clockwise from north and
 * water speed in m/s. $moving is false once a plan has ended.
 */
final class Pose
{
    public function __construct(
        public readonly float $x,
        public readonly float $z,
        public readonly float $h,
        public readonly float $v,
        public readonly bool $moving = true,
    ) {
    }

    /** Plan start rounding from docs/movement-sync.md#trajectory, with the heading wrapped to [0, 2π). */
    public function rounded(): self
    {
        return new self(round($this->x, 3), round($this->z, 3), round(Sailing::wrap($this->h), 6), round(max(0.0, $this->v), 4), $this->moving);
    }

    /** @return array{x: float, z: float, h: float, v: float} */
    public function toArray(): array
    {
        return ['x' => $this->x, 'z' => $this->z, 'h' => $this->h, 'v' => $this->v];
    }
}
