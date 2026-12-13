<?php

declare(strict_types=1);

namespace App\Captain;

use App\Economy\Effects;
use App\Economy\Rejection;

/**
 * INTERIM docking rule (docs/decisions.md 2026-12-13). The client claims it reached a harbour;
 * the server accepts the claim only once the straight line from the last departure to that
 * harbour's dock circle could have been sailed at the passage speed cap. Pure: server time comes in.
 */
final class BerthRule
{
    private function __construct()
    {
    }

    /**
     * Shortest legal passage in ms: max(0, distance(origin, S.harbour) - r_origin - S.dockRadiusM)
     * / passageSpeedCapMs, rounded up. The origin is the departure harbour (its dock radius) or the
     * region spawn (radius 0).
     */
    public static function minPassageMs(string $originId, string $settlementId, CaptainCatalog $catalog): int
    {
        $target = $catalog->settlement($settlementId) ?? throw new \InvalidArgumentException(\sprintf('Unknown settlement "%s".', $settlementId));
        $origin = BerthClaim::SPAWN === $originId ? null : $catalog->settlement($originId);
        $from = null === $origin ? $catalog->spawn() : $origin['harbour'];
        $originRadius = null === $origin ? 0.0 : $origin['dockRadiusM'];
        $gap = max(0.0, hypot($target['harbour']['x'] - $from['x'], $target['harbour']['z'] - $from['z']) - $originRadius - $target['dockRadiusM']);

        return (int) ceil($gap / $catalog->passageSpeedCapMs() * 1000);
    }

    public static function dock(BerthClaim $claim, string $settlementId, CaptainCatalog $catalog, int $nowMs): Rejection|Effects
    {
        if (null === $catalog->settlement($settlementId)) {
            return Rejection::invalid('unknown_settlement', 'There is no harbour by that name.');
        }
        if ($claim->dockedAt === $settlementId) {
            return new Effects();
        }
        if (null !== $claim->dockedAt) {
            return new Rejection('already_docked_elsewhere', 'Cast off before sailing to another harbour.', 409, ['dockedAt' => $claim->dockedAt]);
        }
        if ($claim->originId !== $settlementId) {
            $wait = self::minPassageMs($claim->originId, $settlementId, $catalog) - ($nowMs - $claim->departedAtMs);
            if ($wait > 0) {
                return new Rejection(
                    'passage_too_short',
                    \sprintf('The harbour master has not seen you arrive yet. Try again in %d s.', (int) ceil($wait / 1000)),
                    409,
                    ['retryAfterMs' => $wait],
                );
            }
        }

        return new Effects(berth: new BerthClaim($settlementId, $claim->originId, $claim->departedAtMs, $claim->rejectedDocks));
    }

    public static function undock(BerthClaim $claim, int $nowMs): Effects
    {
        if (null === $claim->dockedAt) {
            return new Effects();
        }

        return new Effects(berth: new BerthClaim(null, $claim->dockedAt, $nowMs, 0));
    }
}
