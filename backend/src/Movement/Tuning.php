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
        public readonly int $voyageMaxWaypoints = 160,
        /** Least distance between a route leg and the shore, world metres. */
        public readonly float $voyageShoreMarginM = 31.0,
        /** A waypoint counts as reached when the closest approach is within this distance. */
        public readonly float $waypointArriveM = 40.0,
        /** Steps per evaluation. A long absence takes several requests. */
        public readonly int $voyageMaxStepsPerEval = 720,
        /** How long an idle or arrived ship stays visible to others after its captain left. */
        public readonly int $awayVisibleMs = 604800000,
        /** Voyage steps one roster may run for all away ships; the rest catch up on later polls. */
        public readonly int $voyageRosterStepsPerSync = 120,
        /** The pilot uses opposed sweeps, a narrow arrival circle and no canvas close to shore. */
        public readonly float $channelShoreM = 95.0,
        public readonly float $channelLookAheadM = 250.0,
        public readonly float $channelArriveM = 8.0,
        public readonly float $channelTurnDeg = 18.0,
        public readonly float $tackHalfWidthM = 600.0,
        public readonly float $tackOpenWaterM = 1600.0,
        public readonly float $stopRadiusM = 5.0,
        public readonly float $stopSpeedMs = 0.05,
        public readonly float $sailChangeSec = 5.0,
        /** Poll interval while nothing afloat is within quietRadiusM, or only scheduled traffic is near a still ship at her berth. */
        public readonly int $quietPollMs = 6000,
        public readonly float $quietRadiusM = 5000.0,
    ) {
        // Two ships closing at 35 m/s each cannot enter the interest radius between two polls,
        // and a plan must still be renewed in time.
        if ($quietPollMs < $pollMs || 2 * $quietPollMs > $renewWithinMs || $quietRadiusM < $interestRadiusM + 0.07 * $quietPollMs) {
            throw new \InvalidArgumentException('A quiet poll must not miss a ship or a renewal.');
        }
        if ($voyageStepMs <= 0 || $voyageStepMs > $segmentMaxMs) {
            throw new \InvalidArgumentException('voyageStepMs must be positive and at most segmentMaxMs.');
        }
        if ($voyageMaxStepsPerEval <= 0) {
            throw new \InvalidArgumentException('A voyage evaluation must advance at least one step.');
        }
        if ($voyageRosterStepsPerSync < 0) {
            throw new \InvalidArgumentException('voyageRosterStepsPerSync must not be negative.');
        }
        if ($channelShoreM <= 0 || $channelLookAheadM < 0 || $channelArriveM <= 0 || $channelArriveM > $waypointArriveM || $channelTurnDeg <= 0 || $channelTurnDeg > 180) {
            throw new \InvalidArgumentException('Invalid channel manoeuvring limits.');
        }
        if ($stopRadiusM <= 0 || $stopSpeedMs <= 0 || $sailChangeSec <= 0) {
            throw new \InvalidArgumentException('Invalid waypoint approach settings.');
        }
        if ($tackHalfWidthM <= 0 || $tackOpenWaterM <= $tackHalfWidthM) {
            throw new \InvalidArgumentException('A tack needs room to turn in open water.');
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
            Json::int($a['voyageMaxWaypoints'] ?? null),
            Json::float($a['voyageShoreMarginM'] ?? null),
            Json::float($a['waypointArriveM'] ?? null),
            Json::int($a['voyageMaxStepsPerEval'] ?? null),
            Json::int($a['awayVisibleMs'] ?? null),
            Json::int($a['voyageRosterStepsPerSync'] ?? null),
            Json::float($a['channelShoreM'] ?? null),
            Json::float($a['channelLookAheadM'] ?? null),
            Json::float($a['channelArriveM'] ?? null),
            Json::float($a['channelTurnDeg'] ?? null),
            Json::float($a['tackHalfWidthM'] ?? null),
            Json::float($a['tackOpenWaterM'] ?? null),
            Json::float($a['stopRadiusM'] ?? null),
            Json::float($a['stopSpeedMs'] ?? null),
            Json::float($a['sailChangeSec'] ?? null),
            Json::int($a['quietPollMs'] ?? null),
            Json::float($a['quietRadiusM'] ?? null),
        );
    }
}
