<?php

declare(strict_types=1);

namespace App\Movement;

/** A voyage evaluated at one instant (VoyageEvaluator::at()). */
final class VoyageState
{
    public function __construct(
        /** Checkpoint at the start of the step that contains $t; the next one to store. */
        public readonly VoyageCheckpoint $checkpoint,
        public readonly int $t,
        public readonly Pose $pose,
        /** Waypoint being sailed to; the waypoint count once arrived. */
        public readonly int $index,
        public readonly string $status,
        public readonly ?int $endedAtMs,
        public readonly float $sailedM,
        /**
         * Estimated seconds to the last waypoint: each remaining leg at the hull's passage speed
         * in the current step's wind. Null once ended, or when a leg points into the wind.
         */
        public readonly ?float $remainingSeconds,
        /** False when voyageMaxStepsPerEval stopped the evaluation short of $t. */
        public readonly bool $complete,
    ) {
    }

    public function sailing(): bool
    {
        return VoyageCheckpoint::SAILING === $this->status;
    }
}
