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
        /** Owner-only change of voyage propulsion, effective from this leg. */
        public readonly ?string $drive = null,
    ) {
    }

    /** Leg rounding from docs/movement-sync.md#trajectory. */
    public static function rounded(int $ms, float $w, float $vt, float $tau, float $s): self
    {
        return new self($ms, round($w, 6), round($vt, 6), round($tau, 6), round($s, 6));
    }

    public function withMs(int $ms): self
    {
        return new self($ms, $this->w, $this->vt, $this->tau, $this->s, $this->drive);
    }

    public function withDrive(string $drive): self
    {
        return new self($this->ms, $this->w, $this->vt, $this->tau, $this->s, $drive);
    }

    /** @return array{ms: int, w: float, vt: float, tau: float, s: float, drive?: string} */
    public function toArray(bool $withIntent = true): array
    {
        $leg = ['ms' => $this->ms, 'w' => $this->w, 'vt' => $this->vt, 'tau' => $this->tau, 's' => $this->s];
        if ($withIntent && null !== $this->drive) {
            $leg['drive'] = $this->drive;
        }

        return $leg;
    }
}
