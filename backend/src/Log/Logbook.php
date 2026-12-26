<?php

declare(strict_types=1);

namespace App\Log;

use App\Calling\CallingNews;
use App\Calling\CallingRules;
use App\Calling\TaskState;
use App\Movement\MovementStore;
use Symfony\Component\DependencyInjection\Attribute\AutowireServiceClosure;
use Symfony\Contracts\Service\ResetInterface;

/**
 * Keeps each captain's log (docs/captains-log.md) inside the actions the server already verifies:
 * a receipt being written, a docking, a hail, a poll whose lookout reports something. Each costs
 * a read or two and at most one write of one row, and its answer carries what changed (LogAnswer).
 * Nothing here moves silver, cargo or standing, and no other rule reads a log.
 *
 * @phpstan-import-type Entry from LogState
 * @phpstan-import-type Deed from LogRules
 * @phpstan-import-type MovementRow from MovementStore
 *
 * @phpstan-type Row array{string,string,int,?string}
 * @phpstan-type Page array{version:int,entries?:list<Row>,counters?:object,more?:true}
 */
final class Logbook implements ResetInterface
{
    /** Receipts read by one request. A long history is written up over several. */
    public const BATCH = 200;

    /** @var Page|null */
    private ?array $news = null;

    /**
     * Every answer asks for news and few have any, so the rules are built on first use.
     *
     * @param \Closure():LogRules     $rules
     * @param \Closure():Lookout      $lookout
     * @param \Closure():CallingRules $callings
     */
    public function __construct(
        private readonly LogStore $store,
        #[AutowireServiceClosure(LogRules::class)] private readonly \Closure $rules,
        #[AutowireServiceClosure(Lookout::class)] private readonly \Closure $lookout,
        #[AutowireServiceClosure(CallingRules::class)] private readonly \Closure $callings,
        private readonly CallingNews $callingNews,
    ) {
    }

    /**
     * The whole log, or only its version when that is the one the caller has. Receipts the log has
     * not counted, from before logs were kept or from a release without them, are written up first.
     *
     * @return Page
     */
    public function read(int $captainId, ?int $version): array
    {
        $log = $this->store->find($captainId);
        if (null === $log) {
            $this->store->open($captainId);
            $log = new LogState();
        }
        $missed = $this->store->receipts($captainId, $log->receiptCursor, self::BATCH);
        if ([] !== $missed) {
            $log = $this->store->transactional(function () use ($captainId, $missed): LogState {
                $log = $this->store->find($captainId, lock: true) ?? throw new \LogicException('The log was just opened.');
                $fresh = $this->count($log, $missed);
                ++$log->version;
                $this->store->save($captainId, $log, [] !== $fresh);

                return $log;
            });
        }
        $page = ['version' => $log->version];
        if ($version !== $log->version) {
            $page += ['entries' => LogStore::rows($log->entries), 'counters' => (object) $log->counters];
        }

        return self::BATCH === \count($missed) ? $page + ['more' => true] : $page;
    }

    /**
     * A receipt just written, in its own transaction and under its captain's lock. A repeated
     * command answers its first receipt and never comes here, so it counts once. Earlier receipts
     * still waiting are counted with it; a longer backlog is left whole for read() to page through.
     *
     * @param array<string,mixed> $receipt
     */
    public function acted(int $captainId, string $command, array $receipt): void
    {
        [$port, $deeds] = Receipts::deeds($command, $receipt);
        // The port was written down on docking.
        if ([] === array_filter($deeds, static fn (array $deed): bool => 'port' !== $deed['type'])) {
            return;
        }
        $log = $this->store->find($captainId, lock: true);
        if (null === $log) {
            return;
        }
        $this->advance($captainId, $log, $deeds, $port);
        $waiting = $this->store->receipts($captainId, $log->receiptCursor, self::BATCH);
        if (self::BATCH === \count($waiting)) {
            return;
        }
        $before = $log->counters;
        $fresh = $this->count($log, $waiting);
        // A prize is paid by whichever ship polls first, so that answer may be another captain's.
        $this->keep($captainId, $log, $fresh, array_diff_assoc($log->counters, $before), tell: 'kraken_prize' !== $command);
    }

    /**
     * What the lookout sees from the ship's stored plan, in the caller's transaction, after her lock.
     *
     * @param MovementRow $ship
     */
    public function sighted(array $ship, int $now): void
    {
        if (isset($ship['captain_id'])) {
            [$port, $deeds] = ($this->lookout)()->report($ship, $now);
            $this->write($ship['captain_id'], $deeds, $now, $port);
        }
    }

    /**
     * A hail the server just answered, in the caller's transaction, after the ship's lock.
     *
     * @param MovementRow $ship
     */
    public function hailed(array $ship, int $target, int $now): void
    {
        if (isset($ship['captain_id'])) {
            [$port] = ($this->lookout)()->nearestPort($ship['plan']->evaluate(min($now, $ship['plan_end_ms'])));
            $this->write($ship['captain_id'], [['type' => 'hail', 'ship' => $target]], $now, $port);
        }
    }

    /** @return Page|null what this request changed in its own captain's log */
    public function news(): ?array
    {
        return $this->news;
    }

    public function reset(): void
    {
        $this->news = null;
    }

    /**
     * A captain whose log was never opened has no row and is skipped: inserting one here would
     * wait for the captain's lock behind the ship's. Receipts are counted when it is opened.
     *
     * @param list<Deed> $deeds
     */
    private function write(int $captainId, array $deeds, int $now, ?string $port): void
    {
        $log = [] === $deeds ? null : $this->store->find($captainId, lock: true);
        if (null === $log) {
            return;
        }
        $this->advance($captainId, $log, $deeds, $port);
        $before = $log->counters;
        $fresh = [];
        foreach ($deeds as $deed) {
            array_push($fresh, ...($this->rules)()->record($log, $deed, $now, $port));
        }
        $moved = array_diff_assoc($log->counters, $before);
        if ([] !== $fresh || [] !== $moved) {
            $this->keep($captainId, $log, $fresh, $moved);
        }
    }

    /**
     * What these deeds do for the commission in hand (docs/commissions.md#progress). Its row is locked.
     *
     * @param list<Deed> $deeds
     */
    private function advance(int $captainId, LogState $log, array $deeds, ?string $port): void
    {
        if (null === $log->work->now) {
            return;
        }
        $work = array_reduce($deeds, fn (TaskState $work, array $deed): TaskState => ($this->callings)()->advance($work, $deed, $port), $log->work);
        if ($work !== $log->work) {
            $this->store->saveTask($captainId, $work);
            $this->callingNews->tell($work);
        }
    }

    /**
     * Counts receipts the log has not reached yet, oldest first.
     *
     * @param list<array{id:int,command:string,response:array<string,mixed>,at:int}> $receipts
     *
     * @return list<Entry>
     */
    private function count(LogState $log, array $receipts): array
    {
        $fresh = [];
        foreach ($receipts as $receipt) {
            if ($receipt['id'] > $log->receiptCursor) {
                [$port, $deeds] = Receipts::deeds($receipt['command'], $receipt['response']);
                foreach ($deeds as $deed) {
                    array_push($fresh, ...($this->rules)()->record($log, $deed, $receipt['at'], $port));
                }
                $log->receiptCursor = $receipt['id'];
            }
        }

        return $fresh;
    }

    /**
     * @param list<Entry>       $fresh
     * @param array<string,int> $moved
     */
    private function keep(int $captainId, LogState $log, array $fresh, array $moved, bool $tell = true): void
    {
        ++$log->version;
        $this->store->save($captainId, $log, [] !== $fresh);
        if ($tell) {
            $this->news = ['version' => $log->version, 'entries' => LogStore::rows($fresh), 'counters' => (object) $moved];
        }
    }
}
