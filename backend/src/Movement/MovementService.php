<?php

declare(strict_types=1);

namespace App\Movement;

use App\Settings\GameSettings;
use Psr\Clock\ClockInterface;

/**
 * Join, intent, sync and leave for server-approved movement plans
 * (docs/movement-sync.md). Each call locks only the caller's own row in one short
 * transaction; the roster is read after the commit without locks. Times are integer UTC ms.
 *
 * Guests (docs/movement-sync.md#guests) sail the same way with three differences: every call
 * first checks the guest play switch (closed: the row is deleted and the call answers
 * guest_play_closed), their hold is always empty, and leave deletes their row.
 *
 * @phpstan-import-type MovementRow from MovementStore
 *
 * @phpstan-type RosterEntry array{actorId: int, kind: 'captain'|'guest', name: string, hullId: string, plan: array<string, mixed>}
 */
final class MovementService
{
    public function __construct(
        private readonly MovementStore $store,
        private readonly MovementData $data,
        private readonly ShipLoadout $loadout,
        private readonly ClockInterface $clock,
        private readonly MovementWind $wind,
        private readonly GameSettings $guestPlay,
        private readonly int $maxConcurrentGuests,
    ) {
    }

    /** @return array{serverTimeMs: int, epoch: int, leaseUntilMs: int, nextPollMs: int, plan: array<string, mixed>} */
    public function join(Actor $actor, string $sceneId, string $hullId, ?string $joinId = null, ?int $resumeEpoch = null): array
    {
        $this->guardGuestPlay($actor);
        if ($sceneId !== $this->data->seaSceneId()) {
            throw MovementException::of('scene_unknown');
        }
        $now = $this->now();
        $tuning = $this->data->tuning();

        $row = $this->store->withLockedRow($actor, function (?array $row, int $actorId) use ($actor, $sceneId, $hullId, $now, $tuning, $joinId, $resumeEpoch): array {
            $loadout = $this->loadoutForJoin($actor, $hullId) ?? throw MovementException::of('hull_unknown');
            if (null !== $row) {
                self::refuseRemoved($row);
            } elseif ($actor->isGuest() && $this->store->liveGuestCount($now) >= $this->maxConcurrentGuests) {
                // A soft cap: two first joins at once may both pass (no global lock).
                throw MovementException::of('guest_capacity');
            }
            if (null !== $row && null !== $joinId) {
                $sameTab = $row['join_id'] === $joinId;
                $live = $row['lease_until_ms'] > $now;
                if ($sameTab && $row['scene_id'] === $sceneId && ($live || $resumeEpoch !== $row['epoch'])) {
                    // A retried or late duplicate join of the tab that holds the epoch: replay it,
                    // even with a dead lease, or a join that lands late would supersede the very
                    // tab that sent it. Only a re-join naming this epoch (resumeEpoch) renews it.
                    return $row;
                }
                if (!$sameTab && null !== $resumeEpoch) {
                    // Another tab joined since: an automatic re-join must not take the ship back.
                    throw MovementException::of('superseded');
                }
            }
            $resume = null !== $row && $row['scene_id'] === $sceneId;
            // After a disconnect this is the frozen final pose: plans never run past their end or the lease.
            $pose = $resume ? $row['plan']->evaluate(min($now, $row['plan_end_ms'], $row['lease_until_ms'])) : $this->data->spawn();
            $intent = $resume && $row['lease_until_ms'] > $now ? $row['intent']->withSeq(0) : Intent::hold($pose->h);
            $epoch = ($row['epoch'] ?? 0) + 1;
            $lease = $now + $tuning->leaseMs;
            $plan = $this->issue($actorId, $sceneId, $epoch, ($row['revision'] ?? 0) + 1, $now, $pose, $intent, $loadout, $lease);
            $next = [
                'id' => $actorId,
                'user_id' => $actor->userId,
                'guest_key' => $actor->guestKey,
                'guest_label' => $actor->guestLabel,
                'removed_at_ms' => null,
                'scene_id' => $sceneId,
                'hull_id' => $loadout->hull->id,
                'join_id' => $joinId ?? '',
                'load_permille' => $loadout->loadPermille,
                'epoch' => $epoch,
                'revision' => $plan->rev,
                'intent_seq' => 0,
                'intent' => $intent,
                'plan' => $plan,
                'plan_end_ms' => $plan->endMs,
                'lease_until_ms' => $lease,
                'lease_renewed_ms' => $now,
                'updated_at_ms' => $now,
            ];
            $this->store->save($next);

            return $next;
        }, create: true);

        return ['serverTimeMs' => $now, 'epoch' => $row['epoch'], 'leaseUntilMs' => $row['lease_until_ms'], 'nextPollMs' => $tuning->pollMs, 'plan' => $row['plan']->toArray()];
    }

    /** @return array{outcome: 'accepted'|'stale', serverTimeMs: int, leaseUntilMs: int, plan: array<string, mixed>} */
    public function intent(Actor $actor, int $epoch, Intent $intent): array
    {
        $this->guardGuestPlay($actor);
        $now = $this->now();
        $tuning = $this->data->tuning();

        [$outcome, $row] = $this->store->withLockedRow($actor, function (?array $row) use ($epoch, $intent, $now, $tuning): array {
            $row = $this->claim($row, $epoch, $now);
            if ($intent->seq <= $row['intent_seq']) {
                return ['stale', $row];
            }
            $intent = new Intent($intent->seq, fmod($intent->headingDeg, 360.0), $intent->sails, $intent->rowing);
            $lease = $now + $tuning->leaseMs;
            $plan = $this->issue($row['id'], $row['scene_id'], $epoch, $row['revision'] + 1, $now, $row['plan']->evaluate($now), $intent, $this->loadoutOf($row), $lease);
            $next = [...$row, 'revision' => $plan->rev, 'intent_seq' => $intent->seq, 'intent' => $intent, 'plan' => $plan, 'plan_end_ms' => $plan->endMs, 'lease_until_ms' => $lease, 'lease_renewed_ms' => $now, 'updated_at_ms' => $now];
            $this->store->save($next);

            return ['accepted', $next];
        });

        return ['outcome' => $outcome, 'serverTimeMs' => $now, 'leaseUntilMs' => $row['lease_until_ms'], 'plan' => $row['plan']->toArray()];
    }

    /** @return array{serverTimeMs: int, leaseUntilMs: int, nextPollMs: int, plan: array<string, mixed>, wind: array{rev: int, fromDeg: float, kn: float, sea: string, source?: string, stale?: bool}, roster: list<RosterEntry>} */
    public function sync(Actor $actor, int $epoch): array
    {
        $guestsOpen = $this->guardGuestPlay($actor);
        $now = $this->now();
        $tuning = $this->data->tuning();

        $row = $this->store->withLockedRow($actor, function (?array $row) use ($epoch, $now, $tuning): array {
            $row = $this->claim($row, $epoch, $now);
            // A plan stopped at the coast or the edge stays stopped until a new intent, so a
            // grounded ship does not write on every poll.
            $stopped = \in_array($row['plan']->end, [CoastGuard::COAST, CoastGuard::EDGE], true);
            $reissued = false;
            if (!$stopped && $row['plan_end_ms'] - $now <= $tuning->renewWithinMs) {
                $lease = $now + $tuning->leaseMs;
                $plan = $this->issue($row['id'], $row['scene_id'], $epoch, $row['revision'] + 1, $now, $row['plan']->evaluate($now), $row['intent'], $this->loadoutOf($row), $lease);
                // A plan that would not reach past the stored one (a ship pinned against the
                // coast) is not worth a write or a new revision for every observer.
                if ($plan->endMs > $row['plan_end_ms']) {
                    $row = [...$row, 'revision' => $plan->rev, 'plan' => $plan, 'plan_end_ms' => $plan->endMs, 'lease_until_ms' => $lease, 'lease_renewed_ms' => $now, 'updated_at_ms' => $now];
                    $this->store->save($row);
                    $reissued = true;
                }
            }
            if (!$reissued && $now - $row['lease_renewed_ms'] >= $tuning->leaseHeartbeatMs) {
                $row = [...$row, 'lease_until_ms' => $now + $tuning->leaseMs, 'lease_renewed_ms' => $now, 'updated_at_ms' => $now];
                $this->store->save($row);
            }

            return $row;
        });

        return [
            'serverTimeMs' => $now,
            'leaseUntilMs' => $row['lease_until_ms'],
            'nextPollMs' => $tuning->pollMs,
            'plan' => $row['plan']->toArray(),
            'wind' => $this->windAt($row, $now)->toArray(),
            'roster' => $this->roster($row, $now, $tuning, $guestsOpen),
        ];
    }

    /** @return array{serverTimeMs: int} */
    public function leave(Actor $actor, int $epoch): array
    {
        $this->guardGuestPlay($actor);
        $now = $this->now();
        $this->store->withLockedRow($actor, function (?array $row) use ($epoch, $now): void {
            if (null === $row || $epoch > $row['epoch']) {
                throw MovementException::of('not_joined');
            }
            self::refuseRemoved($row);
            if ($epoch < $row['epoch']) {
                throw MovementException::of('superseded');
            }
            if (null !== $row['guest_key']) {
                // Nothing a guest does is saved: leaving ends the guest ship.
                $this->store->deleteGuest($row['id']);

                return;
            }
            $at = min($now, $row['lease_until_ms']);
            $pose = $row['plan']->evaluate($at);
            $stopped = (new Pose($pose->x, $pose->z, $pose->h, 0.0))->rounded();
            $old = $row['plan'];
            $plan = new Plan($old->actorId, $old->sceneId, $epoch, $row['revision'] + 1, $at, $stopped, [], $at, PlannedPath::LEASE, $old->wind, $row['intent']);
            $this->store->save([...$row, 'revision' => $plan->rev, 'plan' => $plan, 'plan_end_ms' => $at, 'lease_until_ms' => $at, 'updated_at_ms' => $now]);
        });

        return ['serverTimeMs' => $now];
    }

    /**
     * @param MovementRow|null $row
     *
     * @return MovementRow
     */
    private function claim(?array $row, int $epoch, int $now): array
    {
        if (null === $row || $row['scene_id'] !== $this->data->seaSceneId() || $epoch > $row['epoch']) {
            throw MovementException::of('not_joined');
        }
        self::refuseRemoved($row);
        if ($epoch < $row['epoch']) {
            throw MovementException::of('superseded');
        }
        if ($row['lease_until_ms'] <= $now) {
            throw MovementException::of('lease_expired');
        }

        return $row;
    }

    /**
     * Ends an administrator-removed guest ship's calls with a final answer.
     *
     * @param MovementRow $row
     */
    private static function refuseRemoved(array $row): void
    {
        if (null !== $row['removed_at_ms']) {
            throw MovementException::of('guest_removed');
        }
    }

    /**
     * Captains always pass and get true. For a guest, a closed switch deletes the guest's ship
     * (so it leaves every roster at the next poll) and answers guest_play_closed.
     *
     * @return bool whether guests are shown in rosters
     */
    private function guardGuestPlay(Actor $actor): bool
    {
        $open = $this->guestPlay->guestPlayEnabled();
        if (!$open && $actor->isGuest()) {
            $this->store->withLockedRow($actor, function (?array $row): void {
                if (null !== $row && null === $row['removed_at_ms']) {
                    $this->store->deleteGuest($row['id']);
                }
            });
            throw MovementException::of('guest_play_closed');
        }

        return $open;
    }

    /** Guests sail any catalogue hull with an empty hold; the server keeps no loadout for them. */
    private function loadoutForJoin(Actor $actor, string $hullId): ?Loadout
    {
        if (null !== $actor->userId) {
            return $this->loadout->forJoin($actor->userId, $hullId);
        }
        $hull = $this->data->hull($hullId);

        return null === $hull ? null : new Loadout($hull, 0);
    }

    /** @param MovementRow $row */
    private function loadoutOf(array $row): Loadout
    {
        $hull = $this->data->hull($row['hull_id']) ?? throw MovementException::of('hull_unknown');

        return new Loadout($hull, null === $row['guest_key'] ? $row['load_permille'] : 0);
    }

    private function issue(int $actorId, string $sceneId, int $epoch, int $rev, int $now, Pose $pose, Intent $intent, Loadout $loadout, int $leaseUntilMs): Plan
    {
        $wind = $this->wind->at($sceneId, $pose->x, $pose->z, $now);
        $path = $this->data->planner()->plan($now, $pose, $intent, $loadout->hull, $loadout->loadFraction(), $wind, $leaseUntilMs);

        return Plan::fromPath($path, $actorId, $sceneId, $epoch, $rev, $wind, $intent);
    }

    /**
     * Ships within the interest radius at $now, nearest first, each tagged captain or guest.
     * Guests are left out while guest play is closed. Never carries email, IP, account id or
     * the other ships' intents.
     *
     * @param MovementRow $row
     *
     * @return list<RosterEntry>
     */
    private function roster(array $row, int $now, Tuning $tuning, bool $withGuests): array
    {
        $self = $row['plan']->evaluate($now);
        $near = [];
        foreach ($this->store->liveInScene($row['scene_id'], $now, $row['id'], $withGuests) as $candidate) {
            $p = $candidate['plan']->evaluate($now);
            $distance = hypot($p->x - $self->x, $p->z - $self->z);
            if ($distance <= $tuning->interestRadiusM) {
                $near[] = [$distance, $candidate];
            }
        }
        usort($near, static fn (array $a, array $b): int => [$a[0], $a[1]['actorId']] <=> [$b[0], $b[1]['actorId']]);

        return array_map(static fn (array $n): array => [
            'actorId' => $n[1]['actorId'],
            'kind' => $n[1]['kind'],
            'name' => $n[1]['name'],
            'hullId' => $n[1]['hullId'],
            'plan' => $n[1]['plan']->toArray(false),
        ], \array_slice($near, 0, $tuning->rosterLimit));
    }

    /** @param MovementRow $row */
    private function windAt(array $row, int $now): Wind
    {
        $self = $row['plan']->evaluate($now);

        return $this->wind->at($row['scene_id'], $self->x, $self->z, $now);
    }

    private function now(): int
    {
        return (int) $this->clock->now()->format('Uv');
    }
}
