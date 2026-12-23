<?php

declare(strict_types=1);

namespace App\Duel;

use App\Movement\MovementException;
use App\Movement\MovementStore;
use App\Movement\Tuning;
use App\Shipyard\Refits;
use Psr\Clock\ClockInterface;

/**
 * Called after the owner's actor and voyage locks, before any Kraken lock.
 * Never take the peer's actor lock here.
 *
 * @phpstan-import-type MovementRow from MovementStore
 */
final class AtSea
{
    public function __construct(private readonly DuelStore $store, private readonly Rules $rules, private readonly ClockInterface $clock)
    {
    }

    /**
     * Finish due events on the old plans before planning or renewing a lease.
     * Terminal results are immutable. An unchanged active poll can also read a
     * snapshot if no impact, boundary, plan or lease update is due. Anything
     * that could mutate the duel must read the latest row under lock instead.
     *
     * @param MovementRow|null $row
     */
    public function prepare(?array $row, int &$now, ?Tuning $poll = null): ?Duel
    {
        if (!isset($row['duel_id'])) {
            return null;
        }
        $now = max($now, $row['plan']->t0, $row['updated_at_ms']);
        $duel = $this->store->view($row['duel_id']);
        if ($duel) {
            $now = $this->now($duel, $now);
            if ($poll && $duel->accepted() && (!$duel->npc || $duel->npc->nextMs > $now)
                && self::steady($duel->member($row['id']), $row, $now, $poll)) {
                $before = $duel->cursor;
                $duel->advance($this->rules, $now);
                if ($before === $duel->cursor) {
                    return $duel;
                }
                // A speculative result still requires a locking read.
                $duel = null;
            }
        }
        if (!$duel || !$duel->resolvedMs) {
            $duel = $this->store->lock($row['duel_id']);
            if ($duel) {
                $now = $this->now($duel, $now);
                $before = $duel->cursor;
                $duel->advance($this->rules, $now);
                if ($before !== $duel->cursor) {
                    $this->store->save($duel);
                }
            }
        }
        if (!$duel || ($duel->resolvedMs && $now >= $duel->resolvedMs + $this->rules->duel['resultMs'])) {
            $this->store->assign($row['id'], null);

            return null;
        }

        return $duel;
    }

    private function now(Duel $duel, int $now): int
    {
        return max($duel->throughMs, $now, (int) $this->clock->now()->format('Uv'));
    }

    /** Use the same instant for a game event and its economy receipt after a lock wait. */
    public static function eventTime(\DateTimeImmutable $reading, int $atMs): \DateTimeImmutable
    {
        $elapsed = $atMs - (int) $reading->format('Uv');

        return $elapsed > 0 ? $reading->modify('+'.$elapsed.' milliseconds') : $reading;
    }

    /** @param MovementRow $row */
    private static function steady(Duelist $ship, array $row, int $now, Tuning $poll): bool
    {
        return $row['plan_end_ms'] - $now > $poll->renewWithinMs
            && $now - $row['lease_renewed_ms'] < $poll->leaseHeartbeatMs
            && !self::interrupted($ship, $row) && !self::changed($ship, $row);
    }

    /** @param MovementRow $row */
    private static function interrupted(Duelist $ship, array $row): bool
    {
        return $row['anchored'] || isset($row['town_walk']) || isset($row['cast_ms']) || $row['hull_id'] !== $ship->hullId || Refits::fitted($row['refits'] ?? 0) !== $ship->refits;
    }

    /** @param MovementRow $row */
    private static function changed(Duelist $ship, array $row): bool
    {
        return $ship->plan->rev !== $row['plan']->rev || $ship->plan->epoch !== $row['epoch'] || $ship->leaseMs !== $row['lease_until_ms'];
    }

    /** Register the final plan after any other legitimate server correction.
     *
     * @param MovementRow $row
     */
    public function track(?Duel $duel, array $row, int $now): void
    {
        if (!$duel || $duel->resolvedMs) {
            return;
        }
        $ship = $duel->member($row['id']);
        if (self::interrupted($ship, $row)) {
            $this->interrupt($duel, $now);
        } elseif (self::changed($ship, $row)) {
            if ($duel->throughMs < $now) {
                $duel->advance($this->rules, $now);
            }
            if ($duel->resolvedMs) {
                $this->store->save($duel);

                return;
            }
            $ship->plan = $row['plan'];
            $ship->leaseMs = $row['lease_until_ms'];
            $ship->survey($this->rules, $now);
            ++$duel->cursor;
            $duel->advance($this->rules, $now);
            $this->store->save($duel);
        }
    }

    /** An unaccepted invitation must never stop its recipient fishing, anchoring or leaving.
     *
     * @param MovementRow $row
     */
    public function disengage(array $row, int &$now): ?Duel
    {
        $duel = $this->prepare($row, $now);
        if ($duel?->accepted()) {
            throw MovementException::of('duel_engaged');
        }
        if ($duel) {
            $this->interrupt($duel, $now);
        }

        return $duel;
    }

    public function interrupt(Duel $duel, int $now): void
    {
        if (!$duel->resolvedMs) {
            $duel->finish($now, 'interrupted');
            $this->store->save($duel);
        }
    }

    /** @return array<string,mixed> */
    public function snapshot(Duel $duel, int $actor, int $now): array
    {
        return $duel->snapshot($this->rules, $actor, $now);
    }

    public function pollMs(): int
    {
        return $this->rules->duel['pollMs'];
    }
}
