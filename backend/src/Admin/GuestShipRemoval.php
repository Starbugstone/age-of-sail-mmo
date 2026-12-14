<?php

declare(strict_types=1);

namespace App\Admin;

use App\Audit\AuditLog;
use App\Audit\AuditType;
use App\Entity\User;
use App\Movement\MovementStore;
use App\Movement\Plan;
use App\Movement\PlannedPath;
use App\Movement\Pose;
use Doctrine\ORM\EntityManagerInterface;
use Psr\Clock\ClockInterface;

/**
 * An administrator removes a guest ship from the shared sea (docs/movement-sync.md#guests).
 * Under the guest row's lock the ship stops where it is, its lease ends (it leaves every roster
 * at the next poll) and the row becomes a tombstone: that guest session's next movement call
 * answers 403 guest_removed and the game ends the guest voyage. The tombstone is purged after
 * GuestSession::REMOVED_KEEP_MS. It is not a ban: a new guest session can sail again.
 * Captains are never removed this way.
 */
final class GuestShipRemoval
{
    public function __construct(
        private readonly MovementStore $store,
        private readonly AuditLog $audit,
        private readonly EntityManagerInterface $em,
        private readonly ClockInterface $clock,
    ) {
    }

    /** @return string|null the removed guest's label, or null when there is no such guest ship */
    public function remove(int $actorId, User $admin): ?string
    {
        $now = (int) $this->clock->now()->format('Uv');

        return $this->store->withLockedGuestById($actorId, function (?array $row) use ($now, $admin): ?string {
            if (null === $row || null !== $row['removed_at_ms']) {
                return null;
            }
            $at = min($now, $row['lease_until_ms']);
            $pose = $row['plan']->evaluate($at);
            $old = $row['plan'];
            $plan = new Plan($old->actorId, $old->sceneId, $row['epoch'], $row['revision'] + 1, $at, (new Pose($pose->x, $pose->z, $pose->h, 0.0))->rounded(), [], $at, PlannedPath::LEASE, $old->wind, $row['intent']);
            $this->store->save([...$row, 'revision' => $plan->rev, 'plan' => $plan, 'plan_end_ms' => $at, 'lease_until_ms' => $at, 'removed_at_ms' => $now, 'updated_at_ms' => $now]);
            $label = (string) $row['guest_label'];
            $this->audit->record(AuditType::ADMIN_REMOVE_GUEST_SHIP, $admin, null, ['actorId' => $row['id'], 'guest' => $label]);
            $this->em->flush();

            return $label;
        });
    }
}
