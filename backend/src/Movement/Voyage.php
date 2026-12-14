<?php

declare(strict_types=1);

namespace App\Movement;

/** Constants from shared/data/sailing/voyage.json and the passage speed factors of shared/data/ocean/weather.json. */
final class Voyage
{
    /** @param array<string, float> $passageSpeedFactor sea state id => factor */
    public function __construct(
        public readonly float $groundScale,
        public readonly float $hardTurnScale,
        public readonly float $furledCoastFactor,
        public readonly array $passageSpeedFactor,
        public readonly float $sailingWindFloorMs,
        public readonly float $sailingWindFullMs,
    ) {
        if (!($sailingWindFloorMs >= 0 && $sailingWindFullMs > $sailingWindFloorMs)) {
            throw new \InvalidArgumentException('The sailing wind floor must be nonnegative and below the full-wind speed.');
        }
    }
}
