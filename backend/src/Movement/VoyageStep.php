<?php

declare(strict_types=1);

namespace App\Movement;

/**
 * One evaluated voyage step: the legs from checkpoint $from to checkpoint $next. The legs are
 * exactly those a plan carries, so Trajectory::evaluate($from->t, $from->pose, $legs, t) is the
 * voyage pose for every t inside the step.
 */
final class VoyageStep
{
    /**
     * @param list<Leg>                          $legs
     * @param list<array{atMs: int, index: int}> $passes waypoint index in effect from atMs on
     */
    public function __construct(
        public readonly VoyageCheckpoint $from,
        public readonly array $legs,
        public readonly VoyageCheckpoint $next,
        public readonly ?Wind $wind,
        public readonly ?float $headingDeg,
        public readonly array $passes,
        public readonly bool $rowing = false,
    ) {
    }
}
