<?php

declare(strict_types=1);

namespace App\Faction;

use App\Economy\Effects;
use App\Economy\LedgerLine;
use App\Market\MarketRefusal;
use App\Movement\Json;

/**
 * @phpstan-type Standing array{sequence:int,reputation:int,paid:int,appliedAtMs:int,recent:list<array{targetId:int,appliedAtMs:int}>}
 * @phpstan-type Terms array{access:array<string,list<string>>,rangeM:int,cooldownMs:int,sameShipMs:int,paidPerDay:int,trust:int,bonusMinor:int,actions:array<string,array{target:string,access:string,reputation:int,silverMinor:int,trusted?:string}>}
 */
final class SignalRules
{
    public const NEUTRAL = ['sequence' => 0, 'reputation' => 0, 'paid' => 0, 'appliedAtMs' => 0, 'recent' => []];

    /** @var Terms */
    private readonly array $terms;

    public function __construct(string $sharedDataDir)
    {
        /** @var Terms $terms */
        $terms = Json::decode((string) file_get_contents($sharedDataDir.'/economy/factions.json'));
        $this->terms = $terms;
    }

    public function admits(string $access, int $reputation): bool
    {
        $faction = $reputation < 0 ? 'Pirates' : 'Merchants';

        return in_array($faction, $this->terms['access'][$access] ?? [], true);
    }

    /** The standing label the game shows for a reputation (frontend/apps/ocean-lab/src/atlas/factions.ts). */
    public function allegiance(int $reputation): string
    {
        if ($reputation < 0) {
            return $reputation <= -$this->terms['trust'] ? 'Pirates · Trusted' : 'Pirates';
        }

        return $reputation >= $this->terms['trust'] ? 'Merchants · Trusted' : 'Merchants · Neutral';
    }

    public function historyLimit(): int
    {
        return (int) ceil($this->terms['sameShipMs'] / $this->terms['cooldownMs']);
    }

    /** @param Standing $standing */
    public function signal(array $standing, int $now, int $targetId, string $faction, float $range, string $action): Effects
    {
        $terms = $this->terms;
        $offer = $terms['actions'][$action] ?? null;
        if ($targetId >= 0 || !is_finite($range) || $range < 0 || $range > $terms['rangeM']) {
            throw new MarketRefusal('out_of_range', 'Come within hailing distance of the ship.');
        }
        if (null === $offer || $offer['target'] !== $faction || !$this->admits($offer['access'], $standing['reputation'])) {
            throw new MarketRefusal('invalid_signal', 'That ship cannot answer this signal.', 422);
        }
        $last = $standing['appliedAtMs'];
        $ready = $last + $terms['cooldownMs'];
        foreach ($standing['recent'] as $entry) {
            if ($entry['targetId'] === $targetId) {
                $ready = max($ready, $entry['appliedAtMs'] + $terms['sameShipMs']);
            }
        }
        if ($standing['sequence'] && $now < $ready) {
            throw new MarketRefusal('signal_cooldown', 'Wait for the flags to come down before sending another signal.');
        }
        $paid = intdiv($last, 86400000) === intdiv($now, 86400000) ? $standing['paid'] : 0;
        $before = $standing['reputation'];
        $trusted = isset($offer['trusted']) && ('Merchants' === $faction ? $before : -$before) >= $terms['trust'];
        $silver = $paid < $terms['paidPerDay'] ? $offer['silverMinor'] + ($trusted ? $terms['bonusMinor'] : 0) : 0;
        $after = max(-100, min(100, $before + $offer['reputation']));
        if (!$silver && $after === $before) {
            throw new MarketRefusal('standing_full', 'You have maximum standing and have collected today’s rewards.');
        }

        return new Effects(
            purseDeltaMinor: $silver,
            receipt: [
                'sequence' => $standing['sequence'] + 1, 'targetId' => $targetId, 'action' => $action,
                'reputation' => $after, 'change' => $after - $before, 'silverMinor' => $silver,
                'paid' => $paid + (int) ($silver > 0),
            ],
            ledger: $silver ? [LedgerLine::silver($silver, 'signal:'.$action)] : [],
        );
    }
}
