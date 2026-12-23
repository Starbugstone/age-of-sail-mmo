<?php

declare(strict_types=1);

namespace App\Movement;

use App\Faction\SignalRules;
use App\World\SharedData;

/** The live browser can sail through danger. Only unattended sailing needs clearance. */
final class OfflineSafety
{
    private readonly float $hostileM;
    private readonly int $cooldownMs;
    private readonly int $challengeM;
    private readonly int $pursuitM;

    public function __construct(string $sharedDataDir, private readonly ChallengeWaters $waters, private readonly SignalRules $factions)
    {
        $terms = SharedData::json($sharedDataDir.'/economy/factions.json');
        $this->hostileM = 1000 * Json::float($terms['offlineHostileKm']);
        $this->cooldownMs = 1000 * Json::int($terms['offlineCooldownS']);
        $this->challengeM = Json::int($terms['challengeRangeM']);
        $this->pursuitM = Json::int($terms['rangeM']);
        if ($this->hostileM > 3200 || $this->hostileM < $this->pursuitM || $this->cooldownMs < 0) {
            throw new \InvalidArgumentException('Offline limits must fit the shipping search radius.');
        }
    }

    /** Use the evaluated status, since a stored sailing checkpoint can already have arrived. */
    public static function isProtectedOfflineVoyage(int $leaseUntilMs, int $now, ?string $status): bool
    {
        return $leaseUntilMs <= $now && VoyageStore::SAILING === $status;
    }

    /** @param list<array{observer:Pose,range:float,ship:array{armed:bool,faction:string}}> $fleet */
    public function refusal(array $fleet, int $reputation, ?int $lastChallengeMs, int $now): ?string
    {
        $reason = null;
        foreach ($fleet as $other) {
            if (!$this->factions->hostile($other['ship']['faction'], $reputation) || $other['range'] > $this->hostileM) {
                continue;
            }
            if (null === $reason && !$this->waters->allows($other['observer'])) {
                break;
            }
            $reason ??= 'offline_hostile';
            if ($other['ship']['armed'] && $other['range'] <= $this->pursuitM) {
                if ($other['range'] <= $this->challengeM) {
                    return 'offline_encounter';
                }
                $reason = 'offline_pursued';
            }
        }

        return $reason ?? (null !== $lastChallengeMs && $now < $lastChallengeMs + $this->cooldownMs ? 'offline_cooldown' : null);
    }
}
