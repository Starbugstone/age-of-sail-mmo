<?php

declare(strict_types=1);

namespace App\Movement;

/** Server-side values from shared/data/sailing/movement.json. Tuning defaults, not measurements. */
final class Tuning
{
    public function __construct(
        public readonly int $segmentMaxMs,
        public readonly int $renewWithinMs,
        public readonly int $leaseMs,
        public readonly int $leaseHeartbeatMs,
        public readonly int $pollMs,
        public readonly float $turnChunkDeg,
        public readonly float $minHelmAuthority,
        public readonly int $coastSampleMs,
        public readonly float $coastSampleMaxM,
        public readonly float $edgeMarginM,
        public readonly float $interestRadiusM,
        public readonly int $rosterLimit,
    ) {
    }

    /** @param array<array-key, mixed> $a */
    public static function fromArray(array $a): self
    {
        return new self(
            Json::int($a['segmentMaxMs'] ?? null),
            Json::int($a['renewWithinMs'] ?? null),
            Json::int($a['leaseMs'] ?? null),
            Json::int($a['leaseHeartbeatMs'] ?? null),
            Json::int($a['pollMs'] ?? null),
            Json::float($a['turnChunkDeg'] ?? null),
            Json::float($a['minHelmAuthority'] ?? null),
            Json::int($a['coastSampleMs'] ?? null),
            Json::float($a['coastSampleMaxM'] ?? null),
            Json::float($a['edgeMarginM'] ?? null),
            Json::float($a['interestRadiusM'] ?? null),
            Json::int($a['rosterLimit'] ?? null),
        );
    }
}
