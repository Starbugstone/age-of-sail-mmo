<?php

declare(strict_types=1);

namespace App\Movement;

/**
 * One plan leg: constant yaw rate $w (rad/s, positive = starboard) and a water speed that
 * approaches $vt (m/s) with response time $tau (s). $s is world metres per metre of water travel.
 */
final class Leg
{
    public function __construct(
        public readonly int $ms,
        public readonly float $w,
        public readonly float $vt,
        public readonly float $tau,
        public readonly float $s,
    ) {
    }

    /** Leg rounding from docs/movement-sync.md#trajectory. */
    public static function rounded(int $ms, float $w, float $vt, float $tau, float $s): self
    {
        return new self($ms, round($w, 6), round($vt, 6), round($tau, 6), round($s, 6));
    }

    public function withMs(int $ms): self
    {
        return new self($ms, $this->w, $this->vt, $this->tau, $this->s);
    }

    /** @return array{ms: int, w: float, vt: float, tau: float, s: float} */
    public function toArray(): array
    {
        return ['ms' => $this->ms, 'w' => $this->w, 'vt' => $this->vt, 'tau' => $this->tau, 's' => $this->s];
    }
}
