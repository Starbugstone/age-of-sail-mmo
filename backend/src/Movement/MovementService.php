<?php

declare(strict_types=1);

namespace App\Movement;

use App\Captain\CaptainStore;
use App\Company\Officers;
use App\Company\Wardroom;
use App\Duel\AtSea;
use App\Duel\Duel;
use App\Economy\CommandKey;
use App\Faction\SignalRules;
use App\Kraken\Participant;
use App\Kraken\SeaEncounter;
use App\Market\MarketBook;
use App\Market\OutpostStore;
use App\Settings\GameSettings;
use App\Shipyard\Refits;
use App\Shipyard\Repairs;
use App\World\WorldMap;
use Psr\Clock\ClockInterface;
use Symfony\Component\DependencyInjection\Attribute\AutowireServiceClosure;

/**
 * Join, intent, sync, leave and voyages for server-approved movement plans
 * (docs/movement-sync.md). Ordinary movement locks the caller's rows in one short transaction
 * (voyage orders: captain, then movement_actor, then movement_voyage; the others:
 * movement_actor, then movement_voyage). A live encounter adds its shared header, never
 * the other captain's actor lock. The roster is read after the commit without locks.
 * Times are integer UTC ms. Voyages and away rows are keyed on the movement actor id.
 *
 * Guests (docs/movement-sync.md#guests) sail the same way with four differences: every call
 * first checks the guest play switch (closed: the row is deleted and the call answers
 * guest_play_closed), their hold is always empty, leave deletes their row, and they never get a
 * voyage or an away ship (registered_only).
 *
 * @phpstan-import-type CaptainRow from CaptainStore
 * @phpstan-import-type Contact from Shipping
 * @phpstan-import-type MovementRow from MovementStore
 * @phpstan-import-type VoyageRow from VoyageStore
 * @phpstan-import-type Waypoint from VoyageCourse
 * @phpstan-import-type VoyageAnswer from VoyageKeeper
 * @phpstan-import-type Condition from Repairs
 * @phpstan-import-type WindArray from Plan
 *
 * @phpstan-type RosterEntry array{gunPairs?:int,wear?:'scarred'|'battered',dress?:string,calling?:string,town?:array<string,mixed>,actorId: int, kind: 'captain'|'guest', name: string, hullId: string, plan: array<string, mixed>, away?: true, offlineVoyage?: true, hailing?: true}
 */
final class MovementService
{
    private const WIND_HOLDS_MS = 30000;

    /**
     * The market services load every price rule, which a sync never reads: they are built on first use.
     *
     * @param \Closure():MarketBook   $book
     * @param \Closure():OutpostStore $outposts
     * @param \Closure():ShipLoadout  $loadout
     * @param \Closure():Wardroom     $wardroom
     */
    public function __construct(
        private readonly MovementStore $store,
        private readonly SeaEncounter $kraken,
        private readonly AtSea $duels,
        private readonly WorldMap $world,
        private readonly MovementData $data, private readonly Shipping $shipping,
        private readonly ShipTraffic $traffic,
        #[AutowireServiceClosure(ShipLoadout::class)] private readonly \Closure $loadout,
        private readonly ClockInterface $clock,
        private readonly MovementWind $wind,
        private readonly GameSettings $guestPlay,
        private readonly int $maxConcurrentGuests,
        private readonly VoyageStore $voyages,
        private readonly VoyageKeeper $keeper,
        private readonly RouteLegs $routes,
        private readonly CaptainStore $captains,
        private readonly TownWalk $towns,
        private readonly OfflineSafety $safety,
        private readonly SignalRules $factions,
        #[AutowireServiceClosure(MarketBook::class)] private readonly \Closure $book,
        private readonly \App\Market\MarketActivity $activity,
        private readonly \App\Market\FishingBoats $boats,
        private readonly \App\Market\SupplyWeather $weather,
        private readonly Repairs $repairs,
        #[AutowireServiceClosure(OutpostStore::class)] private readonly \Closure $outposts,
        private readonly \App\Log\Logbook $log,
        private readonly \App\Story\StoryOffers $stories,
        #[AutowireServiceClosure(Wardroom::class)] private readonly \Closure $wardroom,
    ) {
    }

    private function book(): MarketBook
    {
        return ($this->book)();
    }

    private function outposts(): OutpostStore
    {
        return ($this->outposts)();
    }

    private function loadout(): ShipLoadout
    {
        return ($this->loadout)();
    }

    /** @return array{catchingUp: true}|array{serverTimeMs: int, epoch: int, leaseUntilMs: int, nextPollMs: int, plan: array<string, mixed>, voyage?: VoyageAnswer, duel?:array<string,mixed>, condition?:Condition} */
    public function join(Actor $actor, string $sceneId, string $hullId, ?string $joinId = null, ?int $resumeEpoch = null): array
    {
        $this->guardGuestPlay($actor);
        if ($sceneId !== $this->data->seaSceneId()) {
            throw MovementException::of('scene_unknown');
        }
        $now = $this->now();
        $tuning = $this->data->tuning();
        $this->keeper->evaluator()->horizon($now);

        $duel = null;
        [$row, $voyage] = $this->store->withLockedRow($actor, function (?array $row, int $actorId) use ($actor, $sceneId, $hullId, &$now, &$duel, $tuning, $joinId, $resumeEpoch): array {
            $loadout = $this->loadoutForJoin($actor, $hullId, $row['refits'] ?? 0) ?? throw MovementException::of('hull_unknown');
            if (null !== $row) {
                self::refuseRemoved($row);
            } elseif (!$actor->isGuest() && null !== $resumeEpoch) {
                // An automatic re-join for a captain whose ship this tab never sailed: a tab that
                // names no captain and whose account changed its default (docs/captains.md#tabs).
                // Never start it here.
                throw MovementException::of('superseded');
            }
            $voyage = null === $row || $actor->isGuest() ? null : $this->voyages->lockOnJoin($actorId);
            $duel = $this->duels->prepare($row, $now);
            $fight = $duel?->accepted() ? null : $this->kraken->prepareHelm($row, $now);
            if (null !== $row && null !== $joinId) {
                $sameTab = $row['join_id'] === $joinId;
                $live = $row['lease_until_ms'] > $now;
                if ($sameTab && $row['scene_id'] === $sceneId && ($live || $resumeEpoch !== $row['epoch'])) {
                    // A retried or late duplicate join of the tab that holds the epoch: replay it,
                    // even with a dead lease, or a join that lands late would supersede the very
                    // tab that sent it. Only a re-join naming this epoch (resumeEpoch) renews it.
                    return [$row, $voyage];
                }
                if (!$sameTab && null !== $resumeEpoch) {
                    // Another tab joined since: an automatic re-join must not take the ship back.
                    throw MovementException::of('superseded');
                }
            }
            if ($actor->isGuest() && ($row['lease_until_ms'] ?? 0) <= $now && $this->store->liveGuestCount($now) >= $this->maxConcurrentGuests) {
                // A soft cap: two joins at once may both pass (no global lock).
                throw MovementException::of('guest_capacity');
            }
            $resume = null !== $row && $row['scene_id'] === $sceneId;
            $epoch = ($row['epoch'] ?? 0) + 1;
            $lease = $now + $tuning->leaseMs;
            $course = null !== $voyage && $resume ? VoyageStore::course($voyage) : null;
            if (null !== $row && null !== $voyage && null !== $course && VoyageStore::SAILING === $voyage['status'] && null !== $voyage['checkpoint']) {
                // A route may have left and re-entered a trolling lane while nobody
                // observed the intervening legs. A new lease cannot certify that soak.
                if ($row['lease_until_ms'] <= $now) {
                    $row['cast_ms'] = $row['cast_ground'] = null;
                }
                [$next, $voyage] = $this->rejoinVoyage($row, $voyage, $course, $epoch, $joinId, $now, $lease);
                if (null !== $next) {
                    $voyage = $this->clearance($next, $voyage, $now, true);
                    $this->store->save($next);
                }
                $this->voyages->save($this->keeper->withExtent($voyage, $next ?? $row, $now));

                return [$next, $voyage];
            }
            // After a disconnect this is the frozen final pose: plans never run past their end or the lease.
            $pose = $resume ? $row['plan']->evaluate(min($now, $row['plan_end_ms'], $row['lease_until_ms'])) : $this->spawnFor($actor);
            $intent = $resume && $row['lease_until_ms'] > $now ? $row['intent']->withSeq(0) : Intent::hold($pose->h);
            // A sleeping tab can lose its lease after reaching a local pilot mark.
            // Preserve that arrival across the rejoin, without restarting the last heading.
            if ($resume && Plan::ARRIVED === $row['plan']->end && $now >= $row['plan_end_ms'] && null !== $row['intent']->stopAt) {
                $intent = Intent::hold($pose->h, $row['intent']->stopAt);
            }
            $plan = $this->issue($actorId, $sceneId, $epoch, ($row['revision'] ?? 0) + 1, $now, $pose, $intent, $loadout, $lease, $actor->isGuest(), $duel);
            $next = [
                'id' => $actorId,
                'encounter_ms' => $row['encounter_ms'] ?? null,
                'duel_id' => $row['duel_id'] ?? null,
                'anchored' => $resume && $row['anchored'],
                'cast_ms' => $resume ? $row['cast_ms'] : null,
                'cast_ground' => $resume ? ($row['cast_ground'] ?? null) : null,
                'fish_ready_ms' => $row['fish_ready_ms'] ?? null,
                'user_id' => $actor->userId,
                'captain_id' => $actor->captainId,
                'guest_key' => $actor->guestKey,
                'guest_label' => $actor->guestLabel,
                'removed_at_ms' => null,
                'scene_id' => $sceneId,
                'hull_id' => $loadout->hull->id,
                'join_id' => $joinId ?? '',
                'load_permille' => $loadout->loadPermille,
                'refits' => $loadout->refits,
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
            $this->kraken->helm($fight, $next, $now, fn (array $row, Pose $pose, int $now): Plan => $this->resumeAfterKraken($row, $pose, $now));
            $this->duels->track($duel, $next, $now);
            $this->store->save($next);
            $before = $voyage;
            if (null !== $voyage && !$resume && null !== VoyageStore::course($voyage)) {
                // A new scene leaves the old voyage behind.
                $voyage = [...$voyage, 'status' => VoyageStore::IDLE];
            }
            if (null !== $voyage && VoyageStore::SAILING !== $voyage['status'] && 0.0 !== $voyage['away_sailed_m']) {
                // The absence that sailed it has been reported once.
                $voyage = [...$voyage, 'away_sailed_m' => 0.0];
            }
            $voyage = $this->keepAway($voyage, $next, $now, $voyage !== $before);

            return [$next, $voyage];
        }, create: true);

        if (null === $row) {
            return ['catchingUp' => true];
        }

        $answer = ['serverTimeMs' => $now, 'epoch' => $row['epoch'], 'leaseUntilMs' => $row['lease_until_ms'], 'nextPollMs' => $tuning->pollMs, 'plan' => $row['plan']->toArray()];
        if (null !== $actor->captainId) {
            $answer['condition'] = $this->repairs->condition($actor->captainId, $row['hull_id']);
        }
        if ($duel) {
            $answer['duel'] = $this->duels->snapshot($duel, $row['id'], $now);
            if (!$duel->resolvedMs) {
                $answer['nextPollMs'] = $this->duels->pollMs();
            }
        }
        $report = $this->voyageAnswer($voyage, $row['plan'], $now);

        return null === $report ? $answer : $answer + ['voyage' => $report];
    }

    /** @return array{port: string, epoch: int, bookChange:string} */
    public function dock(Actor $actor, int $epoch, string $port): array
    {
        $this->guardGuestPlay($actor);
        // An outpost has no quay: the ship lies off where she stopped and her boat goes in.
        $outpost = $this->outposts()->rules->find($port);
        if (null !== $outpost && null !== $this->outposts()->rules->closed($port)) {
            throw MovementException::of('outpost_closed');
        }
        $quay = $this->world->settlement($port)['quay'] ?? $outpost['approach'] ?? throw MovementException::of('not_at_quay');
        /** @var CaptainRow|null $captain */
        $captain = null;
        $change = $this->store->withLockedRow($actor, function (?array $row) use ($actor, $epoch, $quay, $port, $outpost, &$captain): int {
            $now = $this->now();
            $ship = $this->claim($row, $epoch, $now);
            $voyage = $actor->isGuest() ? null : $this->voyages->lock($ship['id']);
            $this->duels->disengage($ship, $now);
            $this->claim($ship, $epoch, $now);
            $pose = $ship['plan']->evaluate(min($now, $ship['plan_end_ms']));
            if ($ship['anchored'] || VoyageStore::SAILING === ($voyage['status'] ?? null) || 'furled' !== $ship['intent']->sails || $ship['intent']->rowing || $pose->v >= 1852 / 3600
                || !(null === $outpost ? hypot($pose->x - $quay['x'], $pose->z - $quay['z']) < 475 : $this->outposts()->rules->inReach($outpost, $pose))) {
                throw MovementException::of(null === $outpost ? 'not_at_quay' : 'not_lying_off');
            }
            $newVisit = ($ship['town_walk']['port'] ?? null) !== $port;
            if ($newVisit) {
                $change = null === $outpost ? $this->book()->observe($actor->userId, $port, $now) : $this->outposts()->observe($actor->userId, $outpost, $now);
                $ship['town_walk'] = null === $outpost ? $this->towns->dock($port, $now) : ['port' => $port, 'at' => $now, 'outpost' => true];
            }
            // Take the last drift off at the actual mooring. A retry at rest is a read.
            if ($pose->v > 0) {
                $stop = new Pose($pose->x, $pose->z, $pose->h, 0.0);
                $intent = Intent::hold($pose->h)->withSeq($ship['intent_seq']);
                $plan = $this->issue($ship['id'], $ship['scene_id'], $epoch, $ship['revision'] + 1, $now, $stop, $intent, $this->loadoutOf($ship), $ship['lease_until_ms']);
                $next = [...$ship, 'revision' => $plan->rev, 'intent' => $intent, 'plan' => $plan, 'plan_end_ms' => $plan->endMs, 'updated_at_ms' => $now];
                $this->store->save($next);
                $this->keepAway($voyage, $next, $now);
            } elseif ($newVisit) {
                $this->store->walk($ship['id'], $ship['town_walk']);
            }
            if ($newVisit) {
                $this->stories->look($ship, $now);
                if (null !== $captain && null === $outpost) {
                    ($this->wardroom)()->docked($captain, $port, $now);
                }
                $this->log->sighted($ship, $now);
            }

            return $change ?? 0;
        }, first: function () use ($actor, $outpost, &$captain): void {
            // The captain comes before the ship: officers are paid inside this docking.
            $captain = null === $actor->captainId || null === $actor->userId || null !== $outpost ? null : $this->captains->lock($actor->captainId, $actor->userId);
        });

        return ['port' => $port, 'epoch' => $epoch, 'bookChange' => match ($change) {
            1 => 'New entry', 2 => 'Replaced entry', default => 'Already current',
        }];
    }

    /** @return array{anchored:bool,serverTimeMs:int} */
    public function anchor(Actor $actor, int $epoch, bool $down): array
    {
        $this->guardGuestPlay($actor);

        return $this->store->withLockedRow($actor, function (?array $row) use ($actor, $epoch, $down): array {
            $now = $this->now();
            $ship = $this->claim($row, $epoch, $now);
            if ($down !== $ship['anchored']) {
                $before = $actor->isGuest() ? null : $this->voyages->lock($ship['id']);
                $this->duels->disengage($ship, $now);
                $fight = $this->kraken->prepareHelm($ship, $now);
                $this->claim($ship, $epoch, $now);
                if ($down && $this->kraken->engaged($ship)) {
                    throw MovementException::of('offline_encounter');
                }
                [$pose,$voyage] = $this->endVoyage($before, $ship, $now);
                if ($down && !$this->data->canAnchor($pose, $ship['hull_id'], $now)) {
                    throw MovementException::of('too_deep');
                }
                if ($down && $pose->v >= 1852 / 3600) {
                    throw MovementException::of('too_fast');
                }
                $stop = new Pose($pose->x, $pose->z, $pose->h, 0.0);
                $intent = Intent::hold($pose->h)->withSeq($ship['intent_seq']);
                $plan = $this->issue($ship['id'], $ship['scene_id'], $epoch, $ship['revision'] + 1, $now, $stop, $intent, $this->loadoutOf($ship), $ship['lease_until_ms']);
                $next = [...$ship, 'anchored' => $down, 'cast_ms' => null, 'revision' => $plan->rev, 'intent' => $intent, 'plan' => $plan, 'plan_end_ms' => $plan->endMs, 'updated_at_ms' => $now];
                $this->kraken->helm($fight, $next, $now, fn (array $row, Pose $pose, int $now): Plan => $this->resumeAfterKraken($row, $pose, $now));
                $this->store->save($next);
                $this->keepAway($voyage, $next, $now, $voyage !== $before);
            }

            return ['anchored' => $down, 'serverTimeMs' => $now];
        });
    }

    /** Both captain locks are held. Evaluate both leases and plans at the same instant. */
    public function meeting(int $caller, int $epoch, int $other): \DateTimeImmutable
    {
        $ids = [$caller, $other];
        sort($ids);
        foreach ($ids as $id) {
            $ships[$id] = $this->store->lock($id) ?? throw MovementException::of('out_of_range');
        }
        foreach ($ships as $id => $ship) {
            $voyages[$id] = $this->voyages->lock($ship['id']);
        }
        $time = $this->clock->now()->setTimezone(new \DateTimeZone('UTC'));
        $now = (int) $time->format('Uv');
        foreach ($ships as $id => $ship) {
            $this->claim($ship, $caller === $id ? $epoch : $ship['epoch'], $now);
            [$positions[$id]] = $this->currentPose($voyages[$id], $ship, $now);
        }
        $a = $positions[$caller];
        $b = $positions[$other];
        $port = $ships[$caller]['town_walk']['port'] ?? null;
        $there = $ships[$other]['town_walk']['port'] ?? null;
        if ($port !== $there || (null === $port && hypot($a->x - $b->x, $a->z - $b->z) > 1500)) {
            throw MovementException::of('out_of_range');
        }

        return $time;
    }

    /** @return array{untilMs:int,news?:string,bookChange?:string,departure?:array{port:string,observedAt:int}} */
    public function hail(Actor $actor, int $epoch, int $target): array
    {
        $this->guardGuestPlay($actor);
        $guests = $actor->isGuest() || $this->guestPlay->guestPlayEnabled();

        return $this->store->withLockedRow($actor, function (?array $row) use ($actor, $epoch, $target, $guests): array {
            $now = $this->now();
            $ship = $this->claim($row, $epoch, $now);
            $pose = $ship['plan']->evaluate($now);
            if ($target < 0) {
                $voyage = $actor->isGuest() ? null : $this->voyages->lock($ship['id']);
                $duel = $this->duels->prepare($ship, $now);
                if ($duel && isset($duel->diversions()[$target])) {
                    throw MovementException::of('out_of_range');
                }
                $this->claim($ship, $epoch, $now);
                [$pose] = $this->currentPose($voyage, $ship, $now);
                foreach ($this->shipping->nearbyFleet($pose, $now) as $contact) {
                    $npc = $contact['ship'];
                    if (-$npc['id'] !== $target || $contact['range'] > 1500) {
                        continue;
                    }
                    $rival = null !== $actor->userId && $this->factions->hostile('Merchants', $this->reputation($actor->userId));
                    $lane = $contact['lane'];
                    $start = $contact['plan']['startMs'];
                    $stops = Shipping::stops($lane);
                    $origin = $stops[Shipping::leg($stops, Shipping::sailed($contact['plan'], $now))];
                    $port = $origin['port'];
                    $departure = $contact['plan']['departedAt'] ?? ($start + $origin['departMs']);
                    $this->activity->record($actor->userId, 'hail');
                    $this->log->hailed($ship, $target, $now);
                    $answer = ['untilMs' => $now + 12000];
                    if ($rival || 'Merchants' !== $npc['faction'] || $departure < $npc['fromMs']) {
                        return $answer;
                    }
                    // Departure is constant for this leg. The strict upsert is also the replay guard.
                    $changed = $this->book()->observe($actor->userId, $port, $departure, 'hail', true, $npc['name']);

                    if (!$changed) {
                        return $answer + ['news' => 'No newer news.'];
                    }
                    $label = 1 === $changed ? 'New entry' : 'Replaced entry';

                    $news = $label.' · '.($this->world->settlement($port)['name'] ?? $port).' · '.$npc['name'];
                    // Only describe the accepted observation. A guest has different, local stocks.
                    if (null !== $actor->userId) {
                        $entry = $this->book()->entries($actor->userId, $port)[$port];
                        foreach ($entry['snapshot'] as $item) {
                            if ('Famished' === ($item['quote']['cause'] ?? null)) {
                                $news .= ' · Famished when we left, '.intdiv(max(0, $now - $departure), 60000).' min ago.';
                                break;
                            }
                        }
                    }

                    return $answer + ['bookChange' => $label, 'news' => $news, 'departure' => ['port' => $port, 'observedAt' => $departure]];
                }
                throw MovementException::of('out_of_range');
            }
            $other = $target === $ship['id'] ? null : $this->store->liveTarget($target, $ship['scene_id'], $now, $guests)?->evaluate($now);
            if (null === $other || hypot($pose->x - $other->x, $pose->z - $other->z) > 1500) {
                throw MovementException::of('out_of_range');
            }
            $this->activity->record($actor->userId, 'hail');
            $this->store->hail($ship['id'], $target, $now + 12000);
            $this->log->hailed($ship, $target, $now);

            return ['untilMs' => $now + 12000];
        });
    }

    /** Caller holds the captain lock. A toll can still be answered while
     * the captain's current activity prevents an armed pursuit.
     *
     * @return array{Pose, \DateTimeImmutable, MovementRow|null, ?Duel}|null
     */
    public function tollPosition(int $captainId, int $epoch): ?array
    {
        $row = $this->store->lock($captainId);
        $voyage = null === $row ? null : $this->voyages->lock($row['id']);
        $time = $this->clock->now()->setTimezone(new \DateTimeZone('UTC'));
        $now = (int) $time->format('Uv');
        if (null === $row || isset($row['town_walk']) || $this->kraken->engaged($row)) {
            return null;
        }
        $duel = $this->duels->prepare($row, $now);
        if ($duel?->accepted()) {
            return null;
        }
        if ($row['lease_until_ms'] <= $now && null !== $voyage && null !== ($course = VoyageStore::course($voyage)) && null !== $voyage['checkpoint']) {
            $cp = $this->observerCheckpoint($course, $voyage, $row['lease_until_ms'], $now);
            $state = $this->keeper->evaluator()->at($course, $cp, $now);
            if (OfflineSafety::isProtectedOfflineVoyage($row['lease_until_ms'], $now, $state->status)) {
                return null;
            }
        }
        $ship = $this->claim($row, $epoch, $now);
        [$pose] = $this->currentPose($voyage, $ship, $now);

        return [$pose, AtSea::eventTime($time, $now), self::atHelm($ship, $voyage) ? $ship : null, $duel];
    }

    /**
     * @param MovementRow    $ship
     * @param VoyageRow|null $voyage
     */
    private static function atHelm(array $ship, ?array $voyage): bool
    {
        return !$ship['anchored'] && !isset($ship['cast_ms']) && VoyageStore::SAILING !== ($voyage['status'] ?? null);
    }

    /** Caller holds the captain lock. Sample both ships at one instant after any movement lock wait.
     * @return array{Pose, \DateTimeImmutable, MovementRow|null, ?Duel}
     */
    public function signalPosition(int $captainId, int $epoch): array
    {
        $row = $this->store->lock($captainId);
        $voyage = null === $row ? null : $this->voyages->lock($row['id']);
        $time = $this->clock->now()->setTimezone(new \DateTimeZone('UTC'));
        $now = (int) $time->format('Uv');
        $duel = $this->duels->prepare($row, $now);
        $ship = $this->claim($row, $epoch, $now);
        [$pose, $state] = $this->currentPose($voyage, $ship, $now);
        if (null !== $state && !$state->complete) {
            throw MovementException::of('out_of_range');
        }

        $available = !$duel?->accepted() && !isset($ship['town_walk']) && self::atHelm($ship, $voyage) && !$this->kraken->engaged($ship);

        return [$pose, AtSea::eventTime($time, $now), $available ? $ship : null, $duel];
    }

    /**
     * Where a story finds the ship. Caller holds the captain lock. Null while she is fighting.
     *
     * @return array{MovementRow, Pose, \DateTimeImmutable}|null
     */
    public function storyPosition(int $captainId, int $epoch): ?array
    {
        $row = $this->store->lock($captainId);
        $voyage = null === $row ? null : $this->voyages->lock($row['id']);
        $time = $this->clock->now()->setTimezone(new \DateTimeZone('UTC'));
        $now = (int) $time->format('Uv');
        $duel = $this->duels->prepare($row, $now);
        $ship = $this->claim($row, $epoch, $now);
        if ($duel?->accepted() || $this->kraken->engaged($ship)) {
            return null;
        }
        [$pose] = $this->currentPose($voyage, $ship, $now);

        return [$ship, $pose, AtSea::eventTime($time, $now)];
    }

    /** @return array{outcome: 'accepted'|'stale', serverTimeMs: int, leaseUntilMs: int, plan: array<string, mixed>} */
    public function intent(Actor $actor, int $epoch, Intent $intent): array
    {
        $this->guardGuestPlay($actor);
        $now = $this->now();
        $tuning = $this->data->tuning();
        $this->keeper->evaluator()->horizon($now);

        [$outcome, $row] = $this->store->withLockedRow($actor, function (?array $row) use ($actor, $epoch, $intent, &$now, $tuning): array {
            $row = $this->claim($row, $epoch, $now);
            $before = $actor->isGuest() ? null : $this->voyages->lock($row['id']);
            $duel = $this->duels->prepare($row, $now);
            $fight = $duel?->accepted() ? null : $this->kraken->prepareHelm($row, $now);
            $row = $this->claim($row, $epoch, $now);
            if ($row['anchored'] || $intent->seq <= $row['intent_seq']) {
                return ['stale', $row];
            }
            // Manual control wins: a helm order cancels a voyage in progress.
            [$pose, $voyage] = $this->endVoyage($before, $row, $now);
            $intent = new Intent($intent->seq, fmod($intent->headingDeg, 360.0), $intent->sails, $intent->rowing, $intent->stopAt);
            $lease = $now + $tuning->leaseMs;
            $row = $this->makeSail($row, $intent->sails, $pose, $now);
            $plan = $this->issue($row['id'], $row['scene_id'], $epoch, $row['revision'] + 1, $now, $pose, $intent, $this->loadoutOf($row), $lease, $actor->isGuest(), $duel);
            $castMs = $this->activeCast($row, $pose, 'furled' !== $intent->sails || $intent->rowing);
            $next = [...$row, 'cast_ms' => $castMs, 'revision' => $plan->rev, 'intent_seq' => $intent->seq, 'intent' => $intent, 'plan' => $plan, 'plan_end_ms' => $plan->endMs, 'lease_until_ms' => $lease, 'lease_renewed_ms' => $now, 'updated_at_ms' => $now];
            $this->kraken->helm($fight, $next, $now, fn (array $row, Pose $pose, int $now): Plan => $this->resumeAfterKraken($row, $pose, $now));
            $this->duels->track($duel, $next, $now);
            $this->store->save($next);
            $this->keepAway($voyage, $next, $now, $voyage !== $before);

            return ['accepted', $next];
        });

        return ['outcome' => $outcome, 'serverTimeMs' => $now, 'leaseUntilMs' => $row['lease_until_ms'], 'plan' => $row['plan']->toArray()];
    }

    /** @param list<Contact>|null $contacts
     * @param-out list<Contact> $contacts
     *
     * @return array{serverTimeMs: int, leaseUntilMs: int, nextPollMs: int, plan: array<string, mixed>, wind: array{rev: int, fromDeg: float, kn: float, sea: string, source?: string, stale?: bool}, roster: list<RosterEntry>, town?:array<string,mixed>, sea:array<string,mixed>, voyage?: VoyageAnswer, kraken?:array<string,mixed>, duel?:array<string,mixed>} */
    public function sync(Actor $actor, int $epoch, mixed $town = null, ?array &$contacts = null, ?int &$settlement = null, bool $look = false): array
    {
        $this->guardGuestPlay($actor);
        $now = $this->now();
        $tuning = $this->data->tuning();
        $this->keeper->evaluator()->horizon($now);
        $nearest = \INF;

        [$row, $voyage, $state, $fleet, $kraken, $now, $settlement, $duel, $visitActive] = $this->store->withLockedRow($actor, function (?array $row) use ($actor, $epoch, $now, $tuning, $town, $look, &$nearest): array {
            $row = $this->claim($row, $epoch, $now);
            $voyage = $actor->isGuest() ? null : $this->voyages->lock($row['id']);
            $duel = $this->duels->prepare($row, $now, $tuning);
            $row = $this->claim($row, $epoch, $now);
            $originalLease = $row['lease_until_ms'];
            $visit = $this->towns->advance($row['town_walk'] ?? null, $town, $now, $walking);
            $visitChanged = $visit !== ($row['town_walk'] ?? null);
            if ($visitChanged) {
                $row['town_walk'] = $visit;
                $this->store->walk($row['id'], $visit);
            }
            $course = null === $voyage ? null : VoyageStore::course($voyage);
            $state = null;
            $reissued = false;
            if (null !== $voyage && null !== $course && VoyageStore::SAILING === $voyage['status'] && null !== $voyage['checkpoint']) {
                $k = intdiv($now - $course->t0, $tuning->voyageStepMs);
                $state = $this->keeper->evaluator()->at($course, $voyage['checkpoint'], $now);
                if ($k > VoyageKeeper::storedPlanStep($voyage, $row) || !$state->checkpoint->sailing()) {
                    $rev = VoyageKeeper::planRev($voyage, $state->checkpoint);
                    if ($rev > $row['revision']) {
                        // The voyage moved on a step: issue that step's plan, renew the lease and
                        // keep the checkpoint, so the next evaluation starts from here.
                        $plan = $this->keeper->evaluator()->plan($course, $state->checkpoint, $epoch, $rev, $row['intent_seq']);
                        $lease = $now + $tuning->leaseMs;
                        $row = [...$row, 'revision' => $plan->rev, 'intent' => $plan->intent, 'plan' => $plan, 'plan_end_ms' => $plan->endMs, 'lease_until_ms' => $lease, 'lease_renewed_ms' => $now, 'updated_at_ms' => $now];
                        $this->store->save($row);
                        $reissued = true;
                    }
                    $voyage = $this->withCheckpoint($voyage, $state);
                    $this->voyages->save($this->keeper->withExtent($voyage, $row, $now));
                }
            } else {
                // A plan stopped at the coast, the edge or a voyage's end stays stopped until a new
                // intent, so a grounded ship does not write on every poll.
                $stopped = \in_array($row['plan']->end, [CoastGuard::COAST, CoastGuard::EDGE, Plan::ARRIVED], true)
                    || \in_array($voyage['status'] ?? null, [VoyageStore::ARRIVED, VoyageStore::STOPPED], true);
                $remaining = $row['plan_end_ms'] - $now;
                $checking = ShipContact::END === $row['plan']->end;
                // Recheck a predicted contact in case the other ship changed course or left.
                // After impact, let the bow rest briefly before resuming the last helm order.
                $holding = ($checking && (null !== $row['plan']->contactUntilMs
                    ? $now < $row['plan']->contactUntilMs
                    : $remaining <= 0 && $remaining > -ShipContact::HOLD_MS))
                    || (Plan::GRIP === $row['plan']->end && $remaining > 0);
                if (!$stopped && !$holding && $remaining <= $tuning->renewWithinMs) {
                    $lease = $now + $tuning->leaseMs;
                    $plan = $this->issue($row['id'], $row['scene_id'], $epoch, $row['revision'] + 1, $now, $row['plan']->evaluate($now), $row['intent'], $this->loadoutOf($row), $lease, $actor->isGuest(), $duel);
                    // A plan that would not reach past the stored one (a ship pinned against the
                    // coast) is not worth a write or a new revision for every observer.
                    $contact = ShipContact::END === $plan->end;
                    if (($contact && (!$checking || $remaining <= 0 || abs($plan->endMs - $row['plan_end_ms']) > 100))
                        || (!$contact && $plan->endMs > $row['plan_end_ms'])) {
                        $row = [...$row, 'revision' => $plan->rev, 'plan' => $plan, 'plan_end_ms' => $plan->endMs, 'lease_until_ms' => $lease, 'lease_renewed_ms' => $now, 'updated_at_ms' => $now];
                        $this->store->save($row);
                        $reissued = true;
                    }
                }
            }
            $leftGround = null !== $row['cast_ms'] && null === $this->activeCast($row, $row['plan']->evaluate(min($now, $row['plan_end_ms'])));
            if ($leftGround || (!$reissued && $now - $row['lease_renewed_ms'] >= $tuning->leaseHeartbeatMs)) {
                if ($leftGround) {
                    $row['cast_ms'] = null;
                    $row['cast_ground'] = null;
                }
                $row = [...$row, 'lease_until_ms' => $now + $tuning->leaseMs, 'lease_renewed_ms' => $now, 'updated_at_ms' => $now];
                $this->store->save($row);
                $reissued = true;
            }
            if ($reissued && (null === $voyage || VoyageStore::SAILING !== $voyage['status'])) {
                $voyage = $this->keepAway($voyage, $row, $now);
            }

            $fleet = $this->shipping->nearbyFleet($row['plan']->evaluate(min($now, $row['plan_end_ms'])), $now, true, $nearest);
            if (null !== $voyage && null !== $row['user_id']) {
                $checked = $this->clearance($row, $voyage, $now, $reissued, $fleet);
                if ($duel?->npc && ($reissued || $duel->resolvedMs)) {
                    // A pursuing ship can leave its scheduled patrol behind.
                    $checked['last_challenge_ms'] = max($checked['last_challenge_ms'] ?? 0, $duel->resolvedMs ?: $now);
                }
                if ($checked !== $voyage) {
                    $this->voyages->save($checked);
                    $voyage = $checked;
                }
            }

            $plan = $row['plan'];
            $prize = null;
            // An outstanding invitation cannot shield a ship from the Kraken.
            $kraken = $duel?->accepted() ? null : $this->kraken->poll($row, $now, fn (array $row, Pose $pose, int $now): Plan => $this->resumeAfterKraken($row, $pose, $now), $prize);
            if ($now >= $originalLease) {
                // Roll back any provisional heartbeat if the encounter lock
                // advanced the request past its original lease.
                throw MovementException::of('lease_expired');
            }
            if (isset($kraken['pollMs']) && $duel && !$duel->resolvedMs) {
                $this->duels->interrupt($duel, $now);
            }
            $this->duels->track($duel, $row, $now);
            if ($row['plan'] !== $plan) {
                $this->store->save($row);
                $voyage = $this->keepAway($voyage, $row, $now);
            }
            if (isset($kraken['pollMs']) && null !== $voyage) {
                $sailing = VoyageStore::SAILING === $voyage['status'];
                if ($sailing || $reissued || !isset($voyage['last_challenge_ms'])) {
                    $voyage['last_challenge_ms'] = $now;
                    if ($sailing) {
                        $state = null;
                        $voyage['status'] = VoyageStore::CANCELLED;
                        $voyage['offline_refusal'] = null;
                    }
                    $this->voyages->save($this->keeper->withExtent($voyage, $row, $now));
                }
            }

            if ($look) {
                if (!$duel?->accepted() && !isset($kraken['battle'])) {
                    $this->stories->look($row, $now);
                }
                $this->log->sighted($row, $now);
            }

            return [$row, $voyage, $state, $fleet, $kraken, $now, $prize, $duel, $visitChanged || $walking];
        });

        $contacts = isset($row['town_walk']) ? [] : array_slice($fleet, 0, 10);
        // A stationary visitor can ignore scheduled traffic for timing only. The roster
        // still checks both live and away ships, even outside the drawing radius.
        $visiting = isset($row['town_walk']);
        if ($visiting) {
            $nearest = \INF;
        }
        $roster = $this->roster($row, $now, $tuning, $nearest);
        $busy = $visitActive || ($row['hail_until_ms'] ?? 0) > $now
            || ($visiting && !$this->moored($row['plan']));
        $hunt = isset($kraken['battle']) || (isset($kraken['window']) && Participant::gap($kraken['window'], $row['plan']->evaluate($now)) > -$tuning->quietRadiusM);
        $answer = [
            'serverTimeMs' => $now,
            'leaseUntilMs' => $row['lease_until_ms'],
            'nextPollMs' => $kraken['pollMs'] ?? ($busy || $hunt || $nearest <= $tuning->quietRadiusM ? $tuning->pollMs : $tuning->quietPollMs),
            'plan' => $row['plan']->toArray(),
            'wind' => $this->windAt($row, $now),
            'sea' => ['anchored' => $row['anchored'], 'castMs' => $row['cast_ms'], 'readyMs' => $row['fish_ready_ms'], 'merchants' => array_column(array_slice($fleet, 0, 10), 'plan')],
            'roster' => $roster,
        ];
        if ($duel) {
            $answer['duel'] = $this->duels->snapshot($duel, $row['id'], $now);
            // Reserve a slot if the nearest-64 roster or the 200-candidate query
            // clipped the opponent. Public plan only, just like ordinary traffic.
            $peer = $answer['duel']['opponentId'];
            if ($duel->accepted() && !$duel->npc && !in_array($peer, array_column($answer['roster'], 'actorId'), true)) {
                $ship = $duel->member($peer);
                if (count($answer['roster']) >= $tuning->rosterLimit) {
                    array_pop($answer['roster']);
                }
                $answer['roster'][] = ['actorId' => $peer, 'kind' => Actor::CAPTAIN, 'name' => $ship->name, 'hullId' => $ship->hullId,
                    'gunPairs' => Refits::gunPairs($ship->refits), 'plan' => $ship->plan->toArray(false)];
            }
            if (!$duel->resolvedMs) {
                $answer['nextPollMs'] = $this->duels->pollMs();
            }
        }
        $answer['roster'] = $this->withExterior($answer['roster']);
        if ($kraken) {
            $answer['kraken'] = $kraken;
        }
        $answer['sea']['fishing'] = $this->boats->nearby($row['plan']->evaluate(min($now, $row['plan_end_ms'])), $now, $this->weather);
        $answer['sea']['loadPermille'] = $row['load_permille'];
        $answer['sea']['refits'] = Refits::names($row['refits'] ?? 0);
        $hands = Officers::hands($row['refits'] ?? 0);
        if ($hands) {
            $answer['sea']['hands'] = $hands;
        }
        if (null !== $actor->captainId) {
            $answer['sea']['condition'] = $this->repairs->condition($actor->captainId, $row['hull_id']);
        }
        if (isset($row['town_walk']['look'])) {
            $answer['town'] = $row['town_walk'];
        }
        $report = $this->voyageAnswer($voyage, $row['plan'], $now, $state);

        return null === $report ? $answer : $answer + ['voyage' => $report];
    }

    private function moored(Plan $plan): bool
    {
        if (0.0 !== $plan->start->v || $plan->intent->rowing || 'furled' !== $plan->intent->sails) {
            return false;
        }
        foreach ($plan->legs as $leg) {
            if (0.0 !== $leg->vt || 0.0 !== $leg->w) {
                return false;
            }
        }

        return true;
    }

    private function reputation(int $userId): int
    {
        return (int) $this->captains->connection()->fetchOne('SELECT reputation FROM fleet_standing WHERE user_id = ?', [$userId]);
    }

    /**
     * @param MovementRow    $row
     * @param VoyageRow|null $voyage
     */
    private function departureRefusal(array $row, ?array $voyage, Pose $pose, int $now): ?string
    {
        return $this->safety->refusal($this->shipping->nearbyFleet($pose, $now, true), $this->reputation((int) $row['user_id']), $voyage['last_challenge_ms'] ?? null, $now);
    }

    /**
     * Predict a dropped connection at lease expiry. Keep the online pilot running.
     *
     * @param MovementRow        $row
     * @param VoyageRow          $voyage
     * @param list<Contact>|null $fleet
     *
     * @return VoyageRow
     */
    private function clearance(array $row, array $voyage, int $now, bool $renewed, ?array $fleet = null): array
    {
        $sailing = VoyageStore::SAILING === $voyage['status'];
        $fleet ??= $this->shipping->nearbyFleet($row['plan']->evaluate($now), $now, true);
        if (!$sailing && [] === $fleet) {
            return $voyage;
        }
        $rep = $this->reputation((int) $row['user_id']);
        $last = $voyage['last_challenge_ms'] ?? null;
        $reason = $this->safety->refusal($fleet, $rep, $last, $now);
        if ('offline_encounter' === $reason) {
            $voyage['last_challenge_ms'] = $now;
        }
        if ($sailing) {
            if (null === $reason && ($renewed || isset($voyage['offline_refusal']))) {
                $lease = $row['lease_until_ms'];
                [$pose] = $this->currentPose($voyage, $row, $lease);
                $reason = $this->safety->refusal($this->shipping->nearbyFleet($pose, $lease, true), $rep, $last, $lease);
            }
            $voyage['offline_refusal'] = $reason;
        }

        return $voyage;
    }

    /** @param VoyageRow $voyage */
    private function departureCheckpoint(VoyageState $left, array $voyage, int $lease, int $now): VoyageCheckpoint
    {
        $cp = $left->checkpoint;
        if ($lease > $now || !isset($voyage['offline_refusal']) || !$left->sailing()) {
            return $cp;
        }
        $p = $left->pose;

        return new VoyageCheckpoint($cp->step, $cp->t, new Pose($p->x, $p->z, $p->h, 0.0), $left->index, VoyageCheckpoint::STOPPED, $left->sailedM, $lease, $voyage['offline_refusal'], $cp->step);
    }

    /** @param VoyageRow $voyage */
    private function observerCheckpoint(VoyageCourse $course, array $voyage, int $lease, int $now): VoyageCheckpoint
    {
        $cp = $voyage['checkpoint'];
        \assert(null !== $cp);
        if ($lease <= $now && isset($voyage['offline_refusal'])) {
            return $this->departureCheckpoint($this->keeper->evaluator()->at($course, $cp, $lease), $voyage, $lease, $now);
        }

        return $this->keeper->bestCheckpoint($course, $cp, $now);
    }

    /** @return array{serverTimeMs: int} */
    public function leave(Actor $actor, int $epoch): array
    {
        $this->guardGuestPlay($actor);
        $now = $this->now();
        $this->keeper->evaluator()->horizon($now);
        $refusal = $this->store->withLockedRow($actor, function (?array $row) use ($epoch, &$now): ?string {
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

                return null;
            }
            $voyage = $this->voyages->lock($row['id']);
            $this->duels->disengage($row, $now);
            if ($this->kraken->engaged($row)) {
                return 'offline_encounter';
            }
            $at = min($now, $row['lease_until_ms']);
            if (null !== $voyage && VoyageStore::SAILING === $voyage['status']) {
                // The voyage sails on without its captain: end the lease, keep the plan. Observers
                // switch to the plans derived from the voyage, which continue the same legs.
                if ($row['lease_until_ms'] > $now) {
                    [$pose] = $this->currentPose($voyage, $row, $now);
                    $reason = $this->departureRefusal($row, $voyage, $pose, $now);
                    if (null !== $reason) {
                        // Commit the denial before answering. A dropped tab must not bypass it.
                        $voyage['offline_refusal'] = $reason;
                        if ('offline_encounter' === $reason) {
                            $voyage['last_challenge_ms'] = $now;
                        }
                        $this->voyages->save($voyage);

                        return $reason;
                    }
                    $voyage['offline_refusal'] = null;
                    $next = [...$row, 'lease_until_ms' => $at, 'updated_at_ms' => $now];
                    $this->store->save($next);
                    $this->voyages->save($this->keeper->withExtent($voyage, $next, $now));
                }

                return null;
            }
            $pose = $row['plan']->evaluate($at);
            $stopped = (new Pose($pose->x, $pose->z, $pose->h, 0.0))->rounded();
            $old = $row['plan'];
            $plan = new Plan($old->actorId, $old->sceneId, $epoch, $row['revision'] + 1, $at, $stopped, [], $at, PlannedPath::LEASE, $old->wind, $row['intent']);
            $next = [...$row, 'revision' => $plan->rev, 'plan' => $plan, 'plan_end_ms' => $at, 'lease_until_ms' => $at, 'updated_at_ms' => $now];
            $this->store->save($next);
            $this->keepAway($voyage, $next, $now);

            return null;
        });
        if (null !== $refusal) {
            throw MovementException::of($refusal);
        }

        return ['serverTimeMs' => $now];
    }

    /**
     * Sets (or replaces) the voyage of a registered captain from the ship's current pose
     * (docs/movement-sync.md#offline-voyages). Idempotent through $commandId.
     *
     * @param list<mixed> $waypoints
     *
     * @return array{serverTimeMs: int, leaseUntilMs: int, plan: array<string, mixed>, voyage: VoyageAnswer|array{status: string, rev: int}}
     */
    public function voyage(Actor $actor, int $epoch, string $commandId, array $waypoints, string $sails): array
    {
        $actor = self::captainOf($actor);
        $route = $this->waypoints($waypoints);

        return $this->command($actor, $epoch, $commandId, ['set', $epoch, $route, $sails], function (array $row, ?array $voyage, int $now) use ($epoch, $route, $sails): array {
            $tuning = $this->data->tuning();
            [$pose] = $this->currentPose($voyage, $row, $now);
            $row = $this->makeSail($row, $sails, $pose, $now);
            $loadout = $this->loadoutOf($row);
            $start = (new Pose($pose->x, $pose->z, $pose->h, $pose->v))->rounded();
            if ($row['anchored']) {
                throw MovementException::of('anchored');
            }
            $reason = $this->departureRefusal($row, $voyage, $pose, $now);
            if (null !== $reason) {
                throw MovementException::of($reason);
            }
            $route = $this->routes->route($start, $route, $loadout->hull);
            $row['cast_ms'] = $this->activeCast($row, $start, true);
            $course = new VoyageCourse($row['id'], $row['scene_id'], ($voyage['rev'] ?? 0) + 1, $now, $start, $route, $sails, $loadout->hull->id, $loadout->loadPermille, $loadout->refits);
            $cp = VoyageCheckpoint::start($course);
            $voyage = [
                ...($voyage ?? $this->keeper->blank($row['id'], $row['scene_id'], $loadout->hull->id, $now)),
                'rev' => $course->rev, 'status' => VoyageStore::SAILING, 'waypoints' => $course->waypoints, 'sails' => $sails,
                'hull_id' => $course->hullId, 'load_permille' => $course->loadPermille, 'refits' => $course->refits, 't0_ms' => $now, 'start_pose' => $start,
                'checkpoint' => $cp, 'arrived_at_ms' => null, 'plan_epoch' => $epoch, 'rev_base' => $row['revision'] + 1, 'rev_step' => 0,
                'away_sailed_m' => 0.0,
            ];
            $plan = $this->keeper->evaluator()->plan($course, $cp, $epoch, $row['revision'] + 1, $row['intent_seq']);
            $lease = $now + $tuning->leaseMs;
            $next = [...$row, 'revision' => $plan->rev, 'intent' => $plan->intent, 'plan' => $plan, 'plan_end_ms' => $plan->endMs, 'lease_until_ms' => $lease, 'lease_renewed_ms' => $now, 'updated_at_ms' => $now];
            $state = $this->keeper->evaluator()->at($course, $cp, $now);

            $voyage = $this->clearance($next, $voyage, $now, true);

            return [$next, $voyage, ['serverTimeMs' => $now, 'leaseUntilMs' => $lease, 'plan' => $plan->toArray(), 'voyage' => $this->keeper->answer($voyage, $state, $plan)]];
        });
    }

    /**
     * Cancels the voyage: the ship holds where it is under furled sails. Idempotent through
     * $commandId; cancelling with no voyage still stops the ship.
     *
     * @return array{serverTimeMs: int, leaseUntilMs: int, plan: array<string, mixed>, voyage: VoyageAnswer|array{status: string, rev: int}}
     */
    public function cancelVoyage(Actor $actor, int $epoch, string $commandId): array
    {
        $actor = self::captainOf($actor);

        return $this->command($actor, $epoch, $commandId, ['cancel', $epoch], function (array $row, ?array $voyage, int $now) use ($epoch): array {
            [$pose, $voyage] = $this->endVoyage($voyage, $row, $now);
            $voyage ??= $this->keeper->blank($row['id'], $row['scene_id'], $row['hull_id'], $now);
            $lease = $now + $this->data->tuning()->leaseMs;
            $plan = $this->issue($row['id'], $row['scene_id'], $epoch, $row['revision'] + 1, $now, $pose, Intent::hold($pose->h)->withSeq($row['intent_seq']), $this->loadoutOf($row), $lease);
            $next = [...$row, 'revision' => $plan->rev, 'intent' => $plan->intent, 'plan' => $plan, 'plan_end_ms' => $plan->endMs, 'lease_until_ms' => $lease, 'lease_renewed_ms' => $now, 'updated_at_ms' => $now];

            return [$next, $voyage, ['serverTimeMs' => $now, 'leaseUntilMs' => $lease, 'plan' => $plan->toArray(), 'voyage' => ['status' => VoyageStore::CANCELLED, 'rev' => $voyage['rev']]]];
        });
    }

    /**
     * Runs a voyage command under the captain, movement and voyage locks, in that order, and
     * stores its answer for replays of the same commandId.
     *
     * @param list<mixed>                                                                                     $request
     * @param callable(MovementRow, VoyageRow|null, int): array{MovementRow, VoyageRow, array<string, mixed>} $apply
     *
     * @return array{serverTimeMs: int, leaseUntilMs: int, plan: array<string, mixed>, voyage: VoyageAnswer|array{status: string, rev: int}}
     */
    private function command(Actor $captain, int $epoch, string $commandId, array $request, callable $apply): array
    {
        $now = $this->now();
        $this->keeper->evaluator()->horizon($now);
        $hash = bin2hex(CommandKey::hash('voyage', ['request' => $request]));

        /** @var array{serverTimeMs: int, leaseUntilMs: int, plan: array<string, mixed>, voyage: VoyageAnswer|array{status: string, rev: int}} */
        return $this->store->transactional(function () use ($captain, $epoch, $commandId, $hash, $apply, $now): array {
            // Lock root first (backend/README.md#lock-order): the captain this tab sails, whichever
            // captain the account has active now. The voyage row is keyed on the actor id.
            \assert(null !== $captain->userId && null !== $captain->captainId);
            $this->captains->lock($captain->captainId, $captain->userId);
            $actor = $this->store->lock($captain->captainId) ?? throw MovementException::of('not_joined');
            $voyage = $this->voyages->lock($actor['id']);
            if (null !== $voyage && $voyage['command_id'] === $commandId && null !== $voyage['command_answer']) {
                if (!hash_equals($voyage['command_hash'], $hash)) {
                    throw MovementException::of('idempotency_conflict');
                }

                return $voyage['command_answer'];
            }
            $row = $this->claim($actor, $epoch, $now);
            $duel = $this->duels->disengage($row, $now);
            // A helm command can end a pursuit before the next sync records it.
            if ($duel?->npc && null !== $voyage) {
                $voyage['last_challenge_ms'] = max($voyage['last_challenge_ms'] ?? 0, $duel->resolvedMs);
            }
            $this->claim($row, $epoch, $now);
            if ($this->kraken->engaged($row)) {
                throw MovementException::of('offline_encounter');
            }
            [$next, $voyage, $answer] = $apply($row, $voyage, $now);
            $this->store->save($next);
            $this->voyages->save([...$this->keeper->withExtent($voyage, $next, $now), 'command_id' => $commandId, 'command_hash' => $hash, 'command_answer' => $answer]);

            return $answer;
        });
    }

    /**
     * Join after an absence while a voyage sails: evaluate it at the moment the captain left
     * and now, and issue the plan of the current step under the new epoch.
     *
     * @param MovementRow $row
     * @param VoyageRow   $voyage
     *
     * @return array{MovementRow|null, VoyageRow} no lease or plan until the checkpoint reaches now
     */
    private function rejoinVoyage(array $row, array $voyage, VoyageCourse $course, int $epoch, ?string $joinId, int $now, int $lease): array
    {
        $evaluator = $this->keeper->evaluator();
        \assert(null !== $voyage['checkpoint']);
        $cp = $voyage['checkpoint'];
        // A checkpoint past the old lease is a previous batch of this same absence. The
        // movement row stays untouched until the final batch so a retry cannot take the helm early.
        if ($cp->t > $row['lease_until_ms']) {
            $atDeparture = $cp->sailedM - $voyage['away_sailed_m'];
        } else {
            $left = $evaluator->at($course, $cp, min($now, $row['lease_until_ms']));
            $cp = $this->departureCheckpoint($left, $voyage, $row['lease_until_ms'], $now);
            $atDeparture = $left->sailedM;
        }
        $state = $evaluator->at($course, $cp->sailing() ? $this->keeper->bestCheckpoint($course, $cp, $now) : $cp, $now);
        if (VoyageCheckpoint::ARRIVED === $state->status && null !== $state->endedAtMs) {
            $this->book()->arrival((int) $row['user_id'], $state->pose, $state->endedAtMs);
        }
        $voyage = $this->withCheckpoint([...$voyage, 'away_sailed_m' => max(0.0, $state->sailedM - $atDeparture)], $state);
        if (!$state->complete) {
            return [null, $voyage];
        }
        $voyage = [...$voyage, 'plan_epoch' => $epoch, 'rev_base' => $row['revision'] + 1, 'rev_step' => $state->checkpoint->step];
        $plan = $evaluator->plan($course, $state->checkpoint, $epoch, VoyageKeeper::planRev($voyage, $state->checkpoint), 0);
        $next = [
            ...$row,
            'join_id' => $joinId ?? '',
            'epoch' => $epoch,
            'revision' => $plan->rev,
            'intent_seq' => 0,
            'intent' => $plan->intent,
            'plan' => $plan,
            'plan_end_ms' => $plan->endMs,
            'lease_until_ms' => $lease,
            'lease_renewed_ms' => $now,
            'updated_at_ms' => $now,
        ];

        return [$next, $voyage];
    }

    /**
     * Sample the pilot even when the last plan sent to the browser ended a step ago.
     * The caller holds the actor and voyage locks.
     *
     * @param MovementRow    $row
     * @param VoyageRow|null $voyage
     */
    public function tradingPose(array $row, ?array $voyage, int $now): Pose
    {
        return $this->currentPose($voyage, $row, $now)[0];
    }

    /**
     * A haul or seizure changes the pilot's inputs halfway through a leg. Keep the
     * old course up to this instant and start a new revision for the remaining marks.
     * Both rows are already locked before inventory changes in the same transaction.
     */
    public function changeLoad(int $captain, int $load, int $refits, int $now): void
    {
        $row = $this->store->lock($captain);
        $refits |= ($row['refits'] ?? 0) & Officers::ASLEEP;
        if (null === $row || ($load === $row['load_permille'] && $refits === ($row['refits'] ?? 0))) {
            return;
        }
        $voyage = $this->voyages->lock($row['id']);
        $row['load_permille'] = $load;
        $row['refits'] = $refits;
        if (null !== $voyage && VoyageStore::SAILING === $voyage['status']) {
            // An administrator can change the hold of a ship that sails without her captain: follow her as an
            // observer does, past the end of the lease or to where a refused departure stopped her.
            $this->keeper->evaluator()->horizon($now);
            $old = VoyageStore::course($voyage);
            if (null === $old || null === $voyage['checkpoint']) {
                throw MovementException::of('not_joined');
            }
            $from = $row['lease_until_ms'] > $now ? $voyage['checkpoint'] : $this->observerCheckpoint($old, $voyage, $row['lease_until_ms'], $now);
            $state = $this->keeper->evaluator()->at($old, $from, $now);
            if (!$state->complete) {
                throw MovementException::of('voyage_behind');
            }
            if ($state->sailing()) {
                $pose = $state->pose;
                $marks = array_slice($voyage['waypoints'], $state->index);
                if (!$marks) {
                    throw new \LogicException('A sailing course needs a destination.');
                }
                $course = new VoyageCourse($row['id'], $row['scene_id'], $voyage['rev'] + 1, $now, $pose, $marks, $voyage['sails'], $row['hull_id'], $load, $refits);
                $cp = VoyageCheckpoint::start($course);
                $rev = max($row['revision'], VoyageKeeper::planRev($voyage, $state->checkpoint)) + 1;
                $plan = $this->keeper->evaluator()->plan($course, $cp, $row['epoch'], $rev, $row['intent_seq']);
                $row = [...$row, 'revision' => $rev, 'intent' => $plan->intent, 'plan' => $plan, 'plan_end_ms' => $plan->endMs, 'updated_at_ms' => $now];
                $voyage = [...$voyage, 'rev' => $course->rev, 'waypoints' => $marks, 'start_pose' => $pose, 't0_ms' => $now,
                    'load_permille' => $load, 'refits' => $refits, 'checkpoint' => $cp, 'plan_epoch' => $row['epoch'],
                    'rev_base' => $rev, 'rev_step' => 0, 'away_sailed_m' => $this->sailedAway($old, $voyage, $row['lease_until_ms'], $now, $state)];
                if ($row['lease_until_ms'] > $now) {
                    // The new speed moves the place where a dropped connection would leave her.
                    $voyage = $this->clearance($row, $voyage, $now, true);
                }
                $this->voyages->save($this->keeper->withExtent($voyage, $row, $now));
            }
        }
        $this->store->save($row);
    }

    /**
     * Follows a ship that sails without her captain up to now, or for as long as $seconds allow, and keeps the
     * progress. It takes no lock, so that changeLoad() has little left to work out under its own.
     */
    public function catchUp(int $captain, int $seconds): void
    {
        $now = $this->now();
        $row = $this->store->findCaptains([$captain])[$captain] ?? null;
        $voyage = null === $row || $row['lease_until_ms'] > $now ? null : $this->voyages->find($row['id']);
        $course = null === $voyage ? null : VoyageStore::course($voyage);
        if (null === $row || null === $voyage || null === $course || VoyageStore::SAILING !== $voyage['status'] || null === $voyage['checkpoint']) {
            return;
        }
        $this->keeper->evaluator()->horizon($now);
        $until = hrtime(true) + $seconds * 1_000_000_000;
        $step = -1;
        do {
            $from = $this->observerCheckpoint($course, $voyage, $row['lease_until_ms'], $now);
            if ($from->step <= $step) {
                return; // The cache did not keep the last round.
            }
            $step = $from->step;
            $state = $this->keeper->evaluator()->at($course, $from, $now);
            $this->keeper->remember($course, $state->checkpoint);
        } while (!$state->complete && hrtime(true) < $until);
    }

    /**
     * Metres sailed since the lease ended, which a new course must carry on for the captain's return.
     *
     * @param VoyageRow $voyage
     */
    private function sailedAway(VoyageCourse $course, array $voyage, int $lease, int $now, VoyageState $state): float
    {
        $cp = $voyage['checkpoint'];
        if ($lease > $now || null === $cp) {
            return 0.0;
        }
        $atDeparture = $cp->t > $lease ? $cp->sailedM - $voyage['away_sailed_m'] : $this->keeper->evaluator()->at($course, $cp, $lease)->sailedM;

        return max(0.0, $state->sailedM - $atDeparture);
    }

    /**
     * The ship's pose now and its voyage, if any, evaluated at now.
     *
     * @param VoyageRow|null $voyage
     * @param MovementRow    $row
     *
     * @return array{Pose, VoyageState|null}
     */
    private function currentPose(?array $voyage, array $row, int $now): array
    {
        $course = null === $voyage ? null : VoyageStore::course($voyage);
        if (null !== $voyage && null !== $course && VoyageStore::SAILING === $voyage['status'] && null !== $voyage['checkpoint']) {
            $state = $this->keeper->evaluator()->at($course, $voyage['checkpoint'], $now);

            return [$state->pose, $state];
        }

        return [$row['plan']->evaluate($now), null];
    }

    /**
     * Ends any voyage at now: a voyage still sailing is cancelled, one that has arrived or
     * stopped is cleared. Returns the pose to plan from.
     *
     * @param VoyageRow|null $voyage
     * @param MovementRow    $row
     *
     * @return array{Pose, VoyageRow|null}
     */
    private function endVoyage(?array $voyage, array $row, int $now): array
    {
        [$pose, $state] = $this->currentPose($voyage, $row, $now);
        if (null === $voyage || null === VoyageStore::course($voyage)) {
            return [$pose, $voyage];
        }
        $sailing = null !== $state && $state->sailing();

        return [$pose, [...$voyage, 'status' => $sailing ? VoyageStore::CANCELLED : VoyageStore::IDLE, 'arrived_at_ms' => $sailing ? null : ($state->endedAtMs ?? $voyage['arrived_at_ms'])]];
    }

    /**
     * @param VoyageRow $voyage
     *
     * @return VoyageRow
     */
    private function withCheckpoint(array $voyage, VoyageState $state): array
    {
        $cp = $state->checkpoint;
        if ($cp->sailing()) {
            return [...$voyage, 'checkpoint' => $cp];
        }

        return [...$voyage, 'checkpoint' => $cp, 'status' => VoyageCheckpoint::ARRIVED === $cp->status ? VoyageStore::ARRIVED : VoyageStore::STOPPED, 'arrived_at_ms' => $cp->endedAtMs];
    }

    /**
     * Writes the away row when its visibility or box no longer covers the ship, and returns it.
     * Guest rows never get one (VoyageKeeper::eligible()).
     *
     * @param VoyageRow|null $voyage
     * @param MovementRow    $row
     *
     * @return VoyageRow|null
     */
    private function keepAway(?array $voyage, array $row, int $now, bool $changed = false): ?array
    {
        if (!VoyageKeeper::eligible($row)) {
            return $voyage;
        }
        $touched = $changed && null !== $voyage ? $this->keeper->withExtent($voyage, $row, $now) : $this->keeper->touched($voyage, $row, $now);
        if (null === $touched) {
            return $voyage;
        }
        $this->voyages->save($touched);

        return $touched;
    }

    /**
     * @param VoyageRow|null $voyage
     *
     * @return VoyageAnswer|null
     */
    private function voyageAnswer(?array $voyage, Plan $plan, int $now, ?VoyageState $state = null): ?array
    {
        if (null === $voyage || !\in_array($voyage['status'], [VoyageStore::SAILING, VoyageStore::ARRIVED, VoyageStore::STOPPED], true)) {
            return null;
        }
        $course = VoyageStore::course($voyage);
        if (null === $state && null !== $course && null !== $voyage['checkpoint']) {
            $state = $this->keeper->evaluator()->at($course, $voyage['checkpoint'], $now);
        }

        return $this->keeper->answer($voyage, $state, $plan);
    }

    /**
     * Checks the waypoint list shape: 1 to voyageMaxWaypoints objects with finite x and z.
     *
     * @param list<mixed> $waypoints
     *
     * @return non-empty-list<Waypoint>
     */
    private function waypoints(array $waypoints): array
    {
        $max = $this->data->tuning()->voyageMaxWaypoints;
        if ([] === $waypoints || \count($waypoints) > $max) {
            throw MovementException::invalid(['waypoints' => \sprintf('Give 1 to %d waypoints.', $max)]);
        }
        $out = [];
        foreach ($waypoints as $i => $wp) {
            $x = \is_array($wp) ? ($wp['x'] ?? null) : null;
            $z = \is_array($wp) ? ($wp['z'] ?? null) : null;
            if (!(\is_int($x) || \is_float($x)) || !(\is_int($z) || \is_float($z)) || !is_finite((float) $x) || !is_finite((float) $z) || 2 !== \count($wp)) {
                throw MovementException::invalid([\sprintf('waypoints[%d]', $i) => 'Expected {x, z} in world metres.']);
            }
            $out[] = ['x' => round((float) $x, 3), 'z' => round((float) $z, 3)];
        }

        return $out;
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
     * A captain who may order a voyage; guests are refused with registered_only.
     */
    private static function captainOf(Actor $actor): Actor
    {
        if ($actor->isGuest() || null === $actor->userId || null === $actor->captainId) {
            throw MovementException::of('registered_only');
        }

        return $actor;
    }

    /**
     * Where a new ship first joins: a captain's home port (docs/captains.md#home-ports), else the
     * chart spawn. Guests always start at the chart spawn.
     */
    private function spawnFor(Actor $actor): Pose
    {
        $port = null === $actor->captainId ? null : $this->captains->homePort($actor->captainId);
        $settlement = null === $port ? null : $this->world->settlement($port);

        return null === $settlement ? $this->data->spawn() : self::harbourSpawn($settlement['harbour'], $settlement['quay']);
    }

    /**
     * A ship at rest on a port's harbour approach, bow toward the quay: the chart spawn is
     * Venice's approach facing its quay in the same way. Heading 0 is north (+z), clockwise
     * positive, as Trajectory::advance moves it.
     *
     * @param array{x: float, z: float} $harbour
     * @param array{x: float, z: float} $quay
     */
    public static function harbourSpawn(array $harbour, array $quay): Pose
    {
        $h = atan2($quay['x'] - $harbour['x'], $quay['z'] - $harbour['z']);

        return (new Pose($harbour['x'], $harbour['z'], $h, 0.0))->rounded();
    }

    /**
     * Where each of an account's ships is now, for the captains page, read without locks. A ship
     * on an offline voyage is evaluated like an away ship (bounded steps; progress is cached), so
     * a long voyage may show its last cached step until a later read catches up.
     *
     * @param list<int> $captainIds
     *
     * @return array<int, array{x: float, z: float, h: float, moving: bool, live: bool, voyage: string|null}> by captain id
     */
    public function fleet(array $captainIds): array
    {
        $now = $this->now();
        $this->keeper->evaluator()->horizon($now);
        $out = [];
        foreach ($this->store->findCaptains($captainIds) as $captainId => $row) {
            if ($row['scene_id'] !== $this->data->seaSceneId()) {
                continue;
            }
            $voyage = $this->voyages->find($row['id']);
            $course = null === $voyage ? null : VoyageStore::course($voyage);
            $live = $row['lease_until_ms'] > $now;
            if (null !== $voyage && null !== $course && VoyageStore::SAILING === $voyage['status'] && null !== $voyage['checkpoint']) {
                $from = $this->observerCheckpoint($course, $voyage, $row['lease_until_ms'], $now);
                $state = $this->keeper->evaluator()->at($course, $from, $now);
                $this->keeper->remember($course, $state->checkpoint);
                $pose = $state->pose;
                $status = $state->sailing() ? VoyageStore::SAILING : $state->status;
            } else {
                $pose = $row['plan']->evaluate(min($now, $row['plan_end_ms'], max($row['lease_until_ms'], $row['plan']->t0)));
                $status = null;
            }
            $out[$captainId] = ['x' => $pose->x, 'z' => $pose->z, 'h' => $pose->h, 'moving' => $pose->v > 0.05, 'live' => $live, 'voyage' => $status];
        }

        return $out;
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
     * Captains always pass. For a guest, a closed switch deletes the guest's ship (so it leaves
     * every roster at the next poll) and answers guest_play_closed.
     */
    private function guardGuestPlay(Actor $actor): void
    {
        if ($actor->isGuest() && !$this->guestPlay->guestPlayEnabled()) {
            $this->store->withLockedRow($actor, function (?array $row): void {
                if (null !== $row && null === $row['removed_at_ms']) {
                    $this->store->deleteGuest($row['id']);
                }
            });
            throw MovementException::of('guest_play_closed');
        }
    }

    /** Guests sail any catalogue hull with an empty hold; the server keeps no loadout for them. */
    private function loadoutForJoin(Actor $actor, string $hullId, int $before): ?Loadout
    {
        if (null !== $actor->captainId) {
            $loadout = $this->loadout()->forJoin($actor->captainId, $hullId);

            // A pilot who went below does not come up because the page was reloaded.
            return null === $loadout ? null : $this->loadoutWith($hullId, $loadout->loadPermille, $loadout->refits | ($before & Officers::ASLEEP));
        }
        $hull = $this->data->hull($hullId);

        return null === $hull ? null : new Loadout($hull, 0);
    }

    /** @param MovementRow $row */
    private function loadoutOf(array $row): Loadout
    {
        return null === $row['guest_key'] ? $this->loadoutWith($row['hull_id'], $row['load_permille'], $row['refits'] ?? 0) : $this->loadoutWith($row['hull_id'], 0, 0);
    }

    private function loadoutWith(string $hullId, int $loadPermille, int $flags): Loadout
    {
        return new Loadout($this->data->hull($hullId, $flags) ?? throw MovementException::of('hull_unknown'), $loadPermille, $flags);
    }

    /**
     * Making sail from rest: a pilot who dislikes the dark comes on watch or goes below. The sun is
     * only worked out with one aboard.
     *
     * @param MovementRow $row
     *
     * @return MovementRow
     */
    private function makeSail(array $row, string $sails, Pose $pose, int $now): array
    {
        $flags = $row['refits'] ?? 0;
        if ('furled' !== $row['intent']->sails || 'furled' === $sails || true !== ($this->data->officers()->atSea($flags & ~Officers::ASLEEP, 'pilot')['daylight'] ?? null)) {
            return $row;
        }

        return [...$row, 'refits' => Officers::makeSail($flags, $this->data->solarElevationDeg($pose->x, $pose->z, $now) < Officers::DARK_DEG)];
    }

    /** @param MovementRow $row */
    private function resumeAfterKraken(array $row, Pose $pose, int $now): Plan
    {
        return $this->issue($row['id'], $row['scene_id'], $row['epoch'], $row['revision'] + 1, $now, $pose, $row['intent'], $this->loadoutOf($row), $row['lease_until_ms']);
    }

    private function issue(int $actorId, string $sceneId, int $epoch, int $rev, int $now, Pose $pose, Intent $intent, Loadout $loadout, int $leaseUntilMs, bool $guest = false, ?Duel $duel = null): Plan
    {
        $wind = $this->wind->at($sceneId, $pose->x, $pose->z, $now);
        $path = $this->data->planner()->plan($now, $pose, $intent, $loadout->hull, $loadout->loadFraction(), $wind, $leaseUntilMs);

        if (null !== $intent->stopAt) {
            $path = $this->keeper->evaluator()->stopAt($path, $intent->stopAt, $loadout->hull);
        }

        $path = $this->traffic->clip($path, $loadout->hull, $sceneId, $actorId, $guest, $duel?->diversions() ?? []);

        return Plan::fromPath($path, $actorId, $sceneId, $epoch, $rev, $wind, $intent);
    }

    /**
     * @param list<RosterEntry> $roster
     *
     * @return list<RosterEntry>
     */
    private function withExterior(array $roster): array
    {
        $hulls = [];
        foreach ($roster as $ship) {
            if (Actor::CAPTAIN === $ship['kind']) {
                $hulls[$ship['actorId']] = $ship['hullId'];
            }
        }
        $exterior = $this->repairs->exterior($hulls);
        foreach ($roster as $index => $ship) {
            $roster[$index] += $exterior[$ship['actorId']] ?? [];
        }

        return $roster;
    }

    /**
     * Ships within the interest radius at $now, each tagged captain or guest: live ships first,
     * then ships whose captains are away (docs/movement-sync.md#away-ships, `away: true`), each
     * group nearest first. Guests are left out while guest play is closed, and are never away.
     * Never carries email, IP, account id or the other ships' intents. Away ships are read and
     * evaluated without taking their owners' locks. $nearest comes back at most the distance of
     * the nearest ship within the quiet radius.
     *
     * @param MovementRow $row
     *
     * @return list<RosterEntry>
     */
    private function roster(array $row, int $now, Tuning $tuning, float &$nearest): array
    {
        $self = $row['plan']->evaluate($now);
        $near = [];
        $live = $this->store->liveInScene($row['scene_id'], $now, $row['id'], $self, $tuning->quietRadiusM);
        foreach ($live as $candidate) {
            $p = $candidate['plan']->evaluate($now);
            $distance = hypot($p->x - $self->x, $p->z - $self->z);
            $nearest = min($nearest, $distance);
            if ($distance <= $tuning->interestRadiusM) {
                $visit = $candidate['town'];
                $town = isset($row['town_walk']['look'],$visit['look']) && $row['town_walk']['port'] === $visit['port'] ? ['town' => $visit] : [];
                $pairs = Refits::gunPairs($candidate['refits']);
                $near[] = [0, $distance, $candidate['actorId'], ['actorId' => $candidate['actorId'], 'kind' => $candidate['kind'], 'name' => $candidate['name'], 'hullId' => $candidate['hullId'], 'plan' => $candidate['plan']->toArray(false)] + $town + ($pairs ? ['gunPairs' => $pairs] : []) + ($candidate['hailing'] ? ['hailing' => true] : [])];
            }
        }
        $budget = $tuning->voyageRosterStepsPerSync;
        $away = $this->voyages->awayInScene($row['scene_id'], $now, $self->x, $self->z, $tuning->quietRadiusM, MovementStore::CANDIDATE_LIMIT - \count($live), $row['id']);
        foreach ($away as $candidate) {
            $protected = false;
            $plan = $this->awayPlan($candidate, $now, $budget, $protected);
            if (null === $plan) {
                continue;
            }
            $p = $plan->evaluate($now);
            $distance = hypot($p->x - $self->x, $p->z - $self->z);
            $nearest = min($nearest, $distance);
            if ($distance <= $tuning->interestRadiusM) {
                $actorId = $candidate['voyage']['actor_id'];
                $pairs = Refits::gunPairs($candidate['refits']);
                $near[] = [1, $distance, $actorId, ['actorId' => $actorId, 'kind' => Actor::CAPTAIN, 'name' => $candidate['name'], 'hullId' => $candidate['hullId'], 'plan' => $plan->toArray(false), 'away' => true] + ($pairs ? ['gunPairs' => $pairs] : []) + ($protected ? ['offlineVoyage' => true] : [])];
            }
        }
        usort($near, static fn (array $a, array $b): int => [$a[0], $a[1], $a[2]] <=> [$b[0], $b[1], $b[2]]);

        return array_map(static fn (array $n): array => $n[3], \array_slice($near, 0, $tuning->rosterLimit));
    }

    /**
     * The plan an observer sees for an away ship, or null when it is no longer visible or its
     * evaluation has not caught up within this request's step budget (it appears on a later
     * poll; the progress is cached).
     *
     * @param array{voyage: VoyageRow, name: string, hullId: string, epoch: int, revision: int, plan: Plan, leaseUntilMs: int} $candidate
     */
    private function awayPlan(array $candidate, int $now, int &$budget, bool &$protected): ?Plan
    {
        $voyage = $candidate['voyage'];
        $course = VoyageStore::course($voyage);
        $lease = $candidate['leaseUntilMs'];
        if (null === $course || null === $voyage['checkpoint'] || VoyageStore::SAILING !== $voyage['status']) {
            $ended = \in_array($voyage['status'], [VoyageStore::ARRIVED, VoyageStore::STOPPED], true) ? $voyage['arrived_at_ms'] : null;

            return $this->keeper->visibleUntil($voyage, $lease, $ended ?? 0) > $now ? $candidate['plan'] : null;
        }
        $from = $this->observerCheckpoint($course, $voyage, $lease, $now);
        $state = $this->keeper->evaluator()->at($course, $from, $now, max(0, $budget));
        $budget -= max(0, $state->checkpoint->step - $from->step);
        $this->keeper->remember($course, $state->checkpoint);
        if (!$state->complete) {
            return null;
        }
        $protected = OfflineSafety::isProtectedOfflineVoyage($lease, $now, $state->status);
        if (!$state->sailing()) {
            $until = $this->keeper->visibleUntil($voyage, $lease, $state->endedAtMs);
            if ($until < $voyage['visible_until_ms']) {
                $this->voyages->endVisibility($course->actorId, $course->rev, $candidate['epoch'], $until);
            }
            if ($until <= $now) {
                return null;
            }
        }
        if ($voyage['plan_epoch'] !== $candidate['epoch']) {
            return $candidate['plan'];
        }
        // Derived revisions never fall behind the stored plan of the same epoch; at an equal
        // revision both are the same step's plan.
        $rev = VoyageKeeper::planRev($voyage, $state->checkpoint);

        return $rev > $candidate['revision'] ? $this->keeper->evaluator()->plan($course, $state->checkpoint, $candidate['epoch'], $rev, 0) : $candidate['plan'];
    }

    /**
     * The wind of a plan just issued still holds where the ship is: the forecast eases over
     * minutes and tens of kilometres. A ship at rest has an old plan, so its wind is read.
     *
     * @param MovementRow $row
     *
     * @return WindArray
     */
    private function windAt(array $row, int $now): array
    {
        if ($now - $row['plan']->t0 < self::WIND_HOLDS_MS) {
            return $row['plan']->wind;
        }
        $self = $row['plan']->evaluate($now);

        return $this->wind->at($row['scene_id'], $self->x, $self->z, $now)->toArray();
    }

    /**
     * Use the ground as it was at the time of setting, including across UTC midnight.
     * Only trolling lines can stay out when a captain makes way.
     *
     * @param MovementRow $row
     */
    private function activeCast(array $row, Pose $pose, bool $makingWay = false): ?int
    {
        $cast = $row['cast_ms'];
        $id = $row['cast_ground'] ?? null;
        if (null === $cast || null === $id) {
            return null;
        }
        $ground = str_starts_with($id, 'coastal:')
            ? $this->data->fishingGroundAt($pose, substr($id, 8), $cast)
            : $this->data->offshoreGroundAt($pose, $cast);
        if (null === $ground || $id !== $ground['id'] || ($makingWay && 'troll' !== $ground['method'])) {
            return null;
        }

        return $cast;
    }

    private function now(): int
    {
        return (int) $this->clock->now()->format('Uv');
    }
}
