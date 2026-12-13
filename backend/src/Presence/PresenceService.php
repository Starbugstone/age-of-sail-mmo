<?php

declare(strict_types=1);

namespace App\Presence;

use App\Audit\AuditLog;
use App\Audit\AuditType;
use App\Entity\User;
use Psr\Clock\ClockInterface;

/**
 * Accepts position reports for the admin world view. One report per poll; at most one row
 * write per app.presence.min_write_interval_ms per player. See docs/presence.md for the
 * server-approved movement that will replace client-reported positions.
 */
final class PresenceService
{
    public const NEXT_POLL_MS = 3000;

    public function __construct(
        private readonly PresenceStore $store,
        private readonly AuditLog $audit,
        private readonly ClockInterface $clock,
        private readonly int $presenceLeaseMs,
        private readonly int $presenceMinWriteIntervalMs,
    ) {
    }

    public function report(User $user, PresenceReport $report): PresenceResult
    {
        $userId = $user->getId() ?? throw new \LogicException('Only stored accounts report presence.');
        $now = self::ms($this->clock->now());

        [$outcome, $lease, $firstRejection] = $this->store->withLockedRow($userId, function (?array $prev) use ($userId, $report, $now): array {
            $live = null !== $prev && $prev['lease_until_ms'] > $now;
            $sameScene = $live && $prev['scene_id'] === $report->sceneId;
            $lease = $now + $this->presenceLeaseMs;

            if ($sameScene && $now - $prev['reported_at_ms'] < $this->presenceMinWriteIntervalMs) {
                return [PresenceResult::THROTTLED, $prev['lease_until_ms'], false];
            }
            if ($sameScene && !PresenceRules::isPlausibleMove($report->sceneId, $prev['x'], $prev['z'], $report->x, $report->z, $now - $prev['reported_at_ms'])) {
                // Keep the last plausible position and its time, so the allowed distance grows until
                // a real relocation is accepted, but stay online.
                $this->store->save([...$prev, 'lease_until_ms' => $lease, 'rejected_reports' => $prev['rejected_reports'] + 1]);

                return [PresenceResult::REJECTED_JUMP, $lease, 0 === $prev['rejected_reports']];
            }
            $this->store->save([
                'user_id' => $userId,
                'scene_id' => $report->sceneId,
                'x' => round($report->x, 2),
                'z' => round($report->z, 2),
                'heading_deg' => round(PresenceRules::normalizeHeading($report->headingDeg), 1),
                'speed_kn' => null === $report->speedKn ? null : round($report->speedKn, 1),
                'reported_at_ms' => $now,
                'lease_until_ms' => $lease,
                'revision' => ($prev['revision'] ?? 0) + 1,
                'rejected_reports' => $sameScene ? $prev['rejected_reports'] : 0,
            ]);

            return [PresenceResult::STORED, $lease, false];
        });

        if ($firstRejection) {
            // One audit row per lease, not one per poll.
            $this->audit->recordNow(AuditType::PRESENCE_REJECTED, null, $user, ['sceneId' => $report->sceneId]);
        }

        return new PresenceResult($outcome, $now, $lease, self::NEXT_POLL_MS);
    }

    public static function ms(\DateTimeImmutable $t): int
    {
        return (int) $t->format('Uv');
    }
}
