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
        /** Offline voyages (docs/movement-sync.md#offline-voyages): evaluation step, aligned to the voyage start. */
        public readonly int $voyageStepMs = 30000,
        /** Longest voyage; also bounds the steps one evaluation can need. */
        public readonly int $voyageMaxMs = 21600000,
        public readonly int $voyageMaxWaypoints = 160,
        /** Least distance between a route leg and the shore, world metres. */
        public readonly float $voyageShoreMarginM = 31.0,
        /** A waypoint counts as reached when the closest approach is within this distance. */
        public readonly float $waypointArriveM = 40.0,
        /**
         * Most voyage steps the owner's evaluation may run. At least voyageMaxMs / voyageStepMs,
         * so the owner's join after any absence always finishes the voyage.
         */
        public readonly int $voyageMaxStepsPerEval = 720,
        /** How long an idle or arrived ship stays visible to others after its captain left. */
        public readonly int $awayVisibleMs = 604800000,
        /** Voyage steps one roster may run for all away ships; the rest catch up on later polls. */
        public readonly int $voyageRosterStepsPerSync = 120,
    ) {
        if ($voyageStepMs <= 0 || $voyageStepMs > $segmentMaxMs) {
            throw new \InvalidArgumentException('voyageStepMs must be positive and at most segmentMaxMs.');
        }
        if ($voyageMaxMs <= 0 || $voyageMaxStepsPerEval * $voyageStepMs < $voyageMaxMs) {
            throw new \InvalidArgumentException('voyageMaxStepsPerEval must cover voyageMaxMs / voyageStepMs.');
        }
        if ($voyageRosterStepsPerSync < 0) {
            throw new \InvalidArgumentException('voyageRosterStepsPerSync must not be negative.');
        }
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
            Json::int($a['voyageStepMs'] ?? null),
            Json::int($a['voyageMaxMs'] ?? null),
            Json::int($a['voyageMaxWaypoints'] ?? null),
            Json::float($a['voyageShoreMarginM'] ?? null),
            Json::float($a['waypointArriveM'] ?? null),
            Json::int($a['voyageMaxStepsPerEval'] ?? null),
            Json::int($a['awayVisibleMs'] ?? null),
            Json::int($a['voyageRosterStepsPerSync'] ?? null),
        );
    }
}
