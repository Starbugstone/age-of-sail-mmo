<?php

declare(strict_types=1);

namespace App\Movement;

/** Planner output: a rounded start pose and legs, with endMs = t0 + Σ legs[].ms. */
final class PlannedPath
{
    public const OPEN = 'open';
    public const LEASE = 'lease';

    /** @param list<Leg> $legs */
    public function __construct(
        public readonly int $t0,
        public readonly Pose $start,
        public readonly array $legs,
        public readonly int $endMs,
        public readonly string $end,
    ) {
    }

    public function evaluate(int $tMs): Pose
    {
        return Trajectory::evaluate($this->t0, $this->start, $this->legs, $tMs);
    }
}
