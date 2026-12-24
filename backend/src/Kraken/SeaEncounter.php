<?php

declare(strict_types=1);

namespace App\Kraken;

use App\Movement\MovementStore;
use App\Movement\Plan;
use App\Movement\Pose;
use App\Shipyard\Guns;
use App\Shipyard\Refits;
use Psr\Clock\ClockInterface;

/**
 * @phpstan-import-type MovementRow from MovementStore
 * @phpstan-import-type Window from Schedule
 *
 * @phpstan-type Resume callable(MovementRow, Pose, int): Plan
 * @phpstan-type Report array{window:Window,others?:list<Window>,battle?:array<string,mixed>,waiting?:true,pollMs?:int}
 */
final class SeaEncounter
{
    private const LAST_ENTRY_MS = 20000;
    private const RESULT_MS = 120000;

    public function __construct(private readonly Schedule $schedule, private readonly Guns $guns, private readonly EncounterStore $store, private readonly ClockInterface $clock, private readonly MovementStore $movement)
    {
    }

    /** @param MovementRow $row */
    public function engaged(array $row): bool
    {
        return isset($row['encounter_ms'], $row['captain_id']) && $this->store->allowsFastPoll($row['captain_id']);
    }

    /**
     * Lock after any duel header. Sample the event clock before the caller
     * computes a replacement trajectory, checks the lease or renews it.
     *
     * @param MovementRow|null $row
     */
    public function prepareHelm(?array $row, int &$now): ?Encounter
    {
        if (!isset($row['encounter_ms'])) {
            return null;
        }
        $fight = $this->store->lock($row['encounter_ms']);
        $now = max($now, $row['plan']->t0, $row['updated_at_ms'], (int) $this->clock->now()->format('Uv'));
        if (!$fight || !isset($fight->ships[$row['id']])) {
            return null;
        }
        $now = max($now, $fight->lastEventMs);

        return $fight;
    }

    /**
     * Retain the old trajectory through every due impact, even on a helm order between polls.
     *
     * @param MovementRow $row
     * @param Resume      $resume
     *
     * @param-out MovementRow $row
     */
    public function helm(?Encounter $fight, array &$row, int $now, callable $resume): void
    {
        if (!$fight) {
            return;
        }
        $fight->advance($this->schedule, $now);
        $changed = $this->track($fight, $row, $now, $resume);
        $this->store->save($fight, $changed ? $row['id'] : null);
    }

    private function now(Encounter $fight): int
    {
        return max($fight->lastEventMs, (int) $this->clock->now()->format('Uv'));
    }

    /** @param MovementRow $row */
    private static function changed(Participant $s, array $row, int $now, bool $ended): bool
    {
        $p = $row['plan'];

        if ('fighting' !== $s->status) {
            return false;
        }
        if ($s->gripPending || (Plan::GRIP === $p->end && $p->endMs > $now && $s->gripMs <= $now)) {
            return true;
        }

        return $ended ? ($p->contactUntilMs ?? 0) > $now
            : $s->checkCourse || $s->plan->rev !== $p->rev || $s->leaseMs !== $row['lease_until_ms'];
    }

    /** @param MovementRow $row
     * @param Resume $resume
     *
     * @param-out MovementRow $row
     */
    private function track(Encounter $fight, array &$row, int $now, callable $resume): bool
    {
        $s = $fight->ships[$row['id']] ?? null;
        if (!$s || !self::changed($s, $row, $now, (bool) $fight->result)) {
            return false;
        }
        $plan = $row['plan'];
        // Copy the impact pose even if the owner missed the entire grip. A fresh
        // helm order can change the requested course, never move the held hull.
        if ($s->gripPending || ($s->gripMs > $now && Plan::GRIP !== $plan->end)
            || (Plan::GRIP === $plan->end && $plan->endMs > $now && $s->gripMs <= $now)) {
            $plan = $s->heldPlan($plan, $now, $plan->rev + 1);
            $s->gripPending = false;
            if ($plan->endMs <= $now && !$row['anchored']) {
                // A rescuer's shot may have arrived between two owner polls.
                // Issue and register the resumed course in this same revision.
                $plan = $resume($row, $plan->start, $now);
            }
        } elseif ($fight->result && null !== $plan->contactUntilMs) {
            $plan = $resume($row, $plan->evaluate($now), $now);
        }
        if (!$fight->result && Plan::GRIP !== $plan->end && ($s->checkCourse || $s->plan->rev !== $plan->rev)) {
            $plan = HuntBoundary::clip($plan, $fight->pass, $this->schedule->fight['clearanceM'], $now, fresh: $s->plan->rev !== $plan->rev);
        }
        $s->checkCourse = false;
        if ($plan !== $row['plan']) {
            $row['revision'] = $plan->rev;
            $row['plan'] = $plan;
            $row['plan_end_ms'] = $plan->endMs;
            $row['updated_at_ms'] = $now;
        }
        $s->track($plan, $row['lease_until_ms'], $fight->area, $now);

        return true;
    }

    /**
     * Only the live owner's authenticated sync can enter the hunting ground.
     *
     * @param MovementRow $row
     * @param Resume      $resume
     *
     * @param-out MovementRow $row
     *
     * @return Report|null
     */
    public function poll(array &$row, int &$now, callable $resume, ?int &$settlement = null): ?array
    {
        $settlement = null;
        $captain = $row['captain_id'] ?? null;
        if (!$captain) {
            return null;
        }
        $id = $row['id'];
        $previous = $row['encounter_ms'] ?? null;
        if ($previous && $now > $previous + $this->schedule->rules['periodMs'] + self::RESULT_MS) {
            // The claim of a winner nobody paid yet, for example after a crash.
            $settlement = $previous;
            $this->store->assign($id, null);
            $previous = $row['encounter_ms'] = null;
        }
        if (!$previous) {
            $open = $this->store->openTo($this->schedule->open($now), $id, $now - $this->schedule->rules['restMs']);
            if (!$open) {
                return null;
            }
            $pose = $row['plan']->evaluate($now);
            usort($open, static fn (array $a, array $b): int => Participant::gap($b, $pose) <=> Participant::gap($a, $pose));
            $area = $open[0];
            if (isset($row['town_walk']) || Participant::gap($area, $pose) <= 0) {
                return self::sightings($open);
            }
            $fight = $this->arrive($area, $row, $now, $resume);
            if (!$fight || !isset($fight->ships[$id])) {
                return $fight && !$fight->result && $fight->full()
                    ? ['window' => $area, 'waiting' => true] : self::sightings(array_slice($open, 1));
            }
        } else {
            $fight = $this->store->view($previous, $unpaid);
            if ($fight && isset($fight->ships[$id])) {
                $now = max($now, $this->now($fight));
                if ((!$fight->result && $fight->nextEvent() <= $now) || self::changed($fight->ships[$id], $row, $now, (bool) $fight->result)) {
                    $fight = $this->store->lock($previous);
                    if ($fight && isset($fight->ships[$id])) {
                        $now = max($now, $this->now($fight));
                        $fight->advance($this->schedule, $now);
                        $changed = $this->track($fight, $row, $now, $resume);
                        $this->store->save($fight, $changed ? $id : null);
                        $unpaid = 'victory' === $fight->result;
                    }
                }
            }
            if ($fight && !isset($fight->ships[$id])) {
                $fight = $this->store->previous($previous, $id);
                // The header now belongs to the next crew and says nothing about this one's prize.
                $unpaid = true;
            }
        }
        if ($fight && 'victory' === $fight->result && ($unpaid ?? true)) {
            $settlement = $fight->area['startsMs'];
        }
        if (!$fight || !isset($fight->ships[$id]) || ($fight->resolvedMs && $now > $fight->resolvedMs + self::RESULT_MS)) {
            $this->store->assign($id, null);
            $row['encounter_ms'] = null;

            return null;
        }
        $ship = $fight->ships[$id];
        $battle = $fight->snapshot($this->schedule, $this->guns, $id, $now, $this->store->pairs($captain));
        if ('withdrawn' === $ship->status) {
            $this->store->assign($id, null);
            $row['encounter_ms'] = null;
        }
        $fast = !$fight->result && 'fighting' === $ship->status;

        return ['window' => $fight->area, 'battle' => $battle] + ($fast ? ['pollMs' => $this->schedule->rules['encounterPollMs']] : []);
    }

    /**
     * @param list<Window> $open nearest first
     *
     * @return Report|null
     */
    private static function sightings(array $open): ?array
    {
        return $open ? ['window' => $open[0]] + (isset($open[1]) ? ['others' => array_slice($open, 1)] : []) : null;
    }

    /**
     * One entry per captain per stay. After a passer-by, a defeat or a rest
     * following a victory, other captains can hunt until the Kraken moves on. Preserve
     * the previous receipts, settlements and monotonically increasing log.
     *
     * @param Window      $area
     * @param MovementRow $row
     * @param Resume      $resume
     *
     * @param-out MovementRow $row
     */
    private function arrive(array $area, array &$row, int &$now, callable $resume): ?Encounter
    {
        $window = $area['startsMs'];
        $plan = $row['plan'];
        $view = $this->store->view($window);
        if ($view && !$view->result && $view->full() && $view->nextEvent() > $now) {
            return $view;
        }
        $open = !$view && $now + self::LAST_ENTRY_MS < $area['endsMs'] ? Encounter::open($this->schedule, $area, $plan, $now) : null;
        $fight = $this->store->lock($window, $open);
        if (!$fight) {
            return null;
        }
        $now = max($now, $this->now($fight));
        if ($fight->ships) {
            $fight->advance($this->schedule, $now);
            $this->store->save($fight);
        }
        $empty = !$fight->cursor;
        if ($empty || $fight->result) {
            if (('victory' === $fight->result && $now < $fight->resolvedMs + $this->schedule->rules['restMs']) || $now + self::LAST_ENTRY_MS >= $area['endsMs']) {
                if ($empty) {
                    $this->store->discardEmpty($window);
                }

                return null;
            }
            // The first actor to poll need not be the only ship already there.
            // Read the same bounded, unlocked traffic snapshot as a helm order.
            $plans = [];
            $pose = $plan->evaluate($now);
            foreach ($this->movement->contactPlans($plan->sceneId, $now, $plan->actorId, false, $pose, 400) as $nearby) {
                $other = $nearby['plan']->evaluate($now);
                if (hypot($pose->x - $other->x, $pose->z - $other->z) < 400) {
                    $plans[] = $nearby['plan'];
                }
            }
            $next = Encounter::open($this->schedule, $area, $plan, $now, $plans);
            $next->cursor = $fight->cursor;
            $next->attempt = $empty ? 1 : $fight->attempt + 1;
            $fight = $next;
        }
        if ($fight->join($this->schedule, $plan, $row['lease_until_ms'], Refits::fitted($row['refits'] ?? 0), $now)) {
            $this->track($fight, $row, $now, $resume);
            $this->store->assign($row['id'], $window);
            $row['encounter_ms'] = $window;
            $this->store->save($fight);
        } elseif ($empty) {
            $this->store->discardEmpty($window);
        }

        return $fight;
    }
}
