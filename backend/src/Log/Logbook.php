<?php

declare(strict_types=1);

namespace App\Log;

use App\Movement\MovementData;
use App\Movement\MovementStore;
use Psr\Clock\ClockInterface;

/**
 * Keeps each captain's log (docs/captains-log.md) from what the server already verified: the
 * captain's receipts, their ship's stored plan and the hails it answered. Nothing here moves
 * silver, cargo or standing, and no other rule reads a log.
 *
 * @phpstan-import-type Entry from LogState
 * @phpstan-import-type MovementRow from MovementStore
 *
 * @phpstan-type Page array{entries:list<Entry>,total:int,counters:array<string,int>,backlog:bool,more:bool,serverTimeMs:int}
 */
final class Logbook
{
    /** Receipts read by one request. A long history is written up over several. */
    public const BATCH = 200;

    public function __construct(
        private readonly LogStore $store,
        private readonly LogRules $rules,
        private readonly Lookout $lookout,
        private readonly MovementStore $movement,
        private readonly MovementData $data,
        private readonly ClockInterface $clock,
    ) {
    }

    /**
     * Brings the log up to date and answers with it. `$known` is how many entries the caller
     * already has: when none is missing, only what this call wrote is sent. A retry finds the
     * same receipts already counted and writes nothing.
     *
     * @return Page
     */
    public function update(int $captainId, int $known): array
    {
        $this->store->open($captainId);

        return $this->store->transactional(function () use ($captainId, $known): array {
            $log = $this->store->lock($captainId) ?? throw new \LogicException('The log was just opened.');
            $now = $this->now();
            $had = \count($log->entries);
            $before = [$log->counters, $log->receiptCursor];
            $fresh = [];
            $receipts = $this->store->receipts($captainId, $log->receiptCursor, self::BATCH);
            foreach ($receipts as $receipt) {
                [$port, $deeds] = Receipts::deeds($receipt['command'], $receipt['response']);
                foreach ($deeds as $deed) {
                    array_push($fresh, ...$this->rules->record($log, $deed, $receipt['at'], $port));
                }
                $log->receiptCursor = $receipt['id'];
            }
            $ship = $this->movement->findCaptains([$captainId])[$captainId] ?? null;
            if (null !== $ship && $ship['scene_id'] === $this->data->seaSceneId() && $ship['lease_until_ms'] > $now && null === $ship['removed_at_ms']) {
                [$port, $deeds] = $this->lookout->report($ship, $now);
                foreach ($deeds as $deed) {
                    array_push($fresh, ...$this->rules->record($log, $deed, $now, $port));
                }
            }
            if ($before !== [$log->counters, $log->receiptCursor] || [] !== $fresh) {
                $this->store->save($log, $fresh, $now);
            }
            $more = self::BATCH === \count($receipts);

            return [
                'entries' => $known === $had ? $fresh : array_values($log->entries),
                'total' => \count($log->entries),
                'counters' => $log->counters,
                // The first pages of a captain who sailed before logs were kept are history, not news.
                'backlog' => $more || (0 === $before[1] && \count($receipts) > 3),
                'more' => $more,
                'serverTimeMs' => $now,
            ];
        });
    }

    /**
     * A hail the server just answered. Runs in the caller's transaction, after the ship's lock.
     * A captain whose log was never opened has no row, and the hail goes unrecorded: inserting
     * one here would wait for the captain's lock behind the ship's.
     *
     * @param MovementRow $ship
     */
    public function hailed(array $ship, int $target, int $now): void
    {
        $captainId = $ship['captain_id'] ?? null;
        $log = null === $captainId ? null : $this->store->lock($captainId);
        if (null === $log) {
            return;
        }
        $fresh = $this->rules->record($log, ['type' => 'hail', 'ship' => $target], $now, $this->lookout->nearestPort($ship['plan']->evaluate(min($now, $ship['plan_end_ms'])))[0]);
        $this->store->save($log, $fresh, $now);
    }

    private function now(): int
    {
        return (int) $this->clock->now()->format('Uv');
    }
}
