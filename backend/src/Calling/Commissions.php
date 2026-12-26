<?php

declare(strict_types=1);

namespace App\Calling;

use App\Captain\CaptainState;
use App\Captain\CaptainStore;
use App\Economy\CommandKey;
use App\Economy\Effects;
use App\Economy\LedgerLine;
use App\Log\LogStore;
use App\Market\MarketRefusal;
use App\Market\MarketService;
use Doctrine\DBAL\Exception\RetryableException;
use Psr\Clock\ClockInterface;

/**
 * Orders about commissions and traits (docs/commissions.md). Lock order: captain, movement actor,
 * voyage, ship items and cargo, then the captain's log row, which holds the commission in hand, then
 * the receipt. A sale to a town in crisis and a friendly hail lock more rows after a log. Both hold
 * the ship first, as every order here does (backend/README.md#lock-order).
 *
 * @phpstan-type Order array{action:string,offer:string,end:int,traits:list<string>,epoch:int}
 */
final class Commissions
{
    public const ACTIONS = ['take', 'choose', 'finish', 'drop', 'carry'];
    /** Orders that are given on a quay. The others can be given at sea. */
    private const ASHORE = ['take', 'finish', 'carry'];

    public function __construct(
        private readonly CaptainStore $captains,
        private readonly CallingRules $rules,
        private readonly Boards $boards,
        private readonly CallingNews $news,
        private readonly MarketService $market,
        private readonly LogStore $logs,
        private readonly ClockInterface $clock,
    ) {
    }

    /**
     * One read when the game opens or a board is looked at. Later changes come with the answers that made them.
     *
     * @return array{record:CallingRecord,task:TaskState,board:list<array<string,mixed>>}
     */
    public function read(int $captainId, ?string $port): array
    {
        return [...$this->logs->callingOf($captainId), 'board' => null === $port ? [] : $this->boards->at($port, (int) $this->clock->now()->format('Uv'))];
    }

    /**
     * @param Order $order
     *
     * @return array<string,mixed> the receipt; the same command answers it again
     */
    public function order(int $userId, ?int $captainId, string $commandId, array $order): array
    {
        // Asked again after a reconnect, the same order has another epoch and is still the same.
        $key = CommandKey::of($commandId, 'calling', array_diff_key($order, ['epoch' => 0]));
        $db = $this->captains->connection();
        $db->executeStatement('SET SESSION innodb_lock_wait_timeout = 2');
        try {
            $again = false;
            $receipt = $db->transactional(function () use ($userId, $captainId, $key, $order, &$again): array {
                $visit = \in_array($order['action'], self::ASHORE, true)
                    ? $this->market->ashore($userId, $captainId, $key, $order['epoch'])
                    : $this->market->aboard($userId, $captainId, $key, $order['epoch']);
                $again = isset($visit['receipt']);

                return $visit['receipt'] ?? $this->decide($visit['state'], $visit['port'] ?? '', $visit['now'], $key, $order);
            });
            // The first answer was lost, and with it what the order changed. Read after the commit, so that it is never an older state.
            $captain = $again ? $captainId ?? $this->captains->activeId($userId) : null;
            foreach (null === $captain ? [] : $this->logs->callingOf($captain) as $current) {
                $this->news->tell($current);
            }

            return $receipt;
        } catch (RetryableException) {
            throw new MarketRefusal('busy', 'The board is busy. Try again.', 503);
        }
    }

    /**
     * @param Order $order
     *
     * @return array<string,mixed>
     */
    private function decide(CaptainState $state, string $port, \DateTimeImmutable $now, CommandKey $key, array $order): array
    {
        $receipt = ['settlementId' => '' === $port ? null : $port, 'action' => $order['action'], 'purseMinor' => $state->purseMinor];
        if ('carry' === $order['action']) {
            if (!$this->rules->mayCarry($state->calling, $order['traits'])) {
                throw self::refused('Those traits cannot be carried together.');
            }
            // Otherwise both traits of a pair would work in one visit: buy with one, then sell with the other.
            if ([] !== array_diff($state->calling->traits, $order['traits']) && $port === $this->captains->lastBusinessPort($state->id)) {
                throw self::refused('You have done business here. Put a trait aside in another port, before you trade there.');
            }
            $record = CallingRules::carry($state->calling, $order['traits']);
            $this->news->tell($record);

            return $this->market->settleCalling($state, new Effects(receipt: [...$receipt, 'traits' => implode(',', $order['traits'])], calling: $record), $key, $now);
        }
        $task = $this->logs->lockTask($state->id);
        $ms = (int) $now->format('Uv');
        if ('take' === $order['action']) {
            if (null !== $task->now) {
                throw self::refused('One commission at a time. Finish or give up the one in hand.');
            }
            $offer = array_column($this->boards->at($port, $ms), null, 'key')[$order['offer']] ?? null;
            if (null === $offer || isset($state->calling->taken[$offer['key']])) {
                throw self::refused('That paper is no longer on the board.');
            }
            $next = CallingRules::start($task, $offer);
            $effects = new Effects(receipt: [...$receipt, 'offer' => $offer['key'], 'work' => $offer['work']]);
        } else {
            $hand = $task->now ?? throw self::refused('No commission in hand.');
            // Another tab may have given this paper up and taken the next one, or chosen another end.
            if ($hand['key'] !== $order['offer'] || ('finish' === $order['action'] && null !== $hand['end'] && $hand['end'] !== $order['end'])) {
                throw self::refused('The commission in hand has changed. Look again.');
            }
            $receipt += ['offer' => $hand['key'], 'work' => $hand['work']];
            // A work a later release took away can still be given up.
            $turning = isset($this->rules->works[$hand['work']]) && $this->rules->turning($hand);
            if ('drop' === $order['action']) {
                $next = $task->next(null);
                $effects = new Effects(receipt: $receipt);
            } elseif ('choose' === $order['action']) {
                if (!$turning || null !== $hand['end']) {
                    throw self::refused('There is nothing to decide now.');
                }
                $next = $task->next([...$hand, 'end' => $order['end']]);
                $effects = new Effects(receipt: [...$receipt, 'end' => $order['end']]);
            } else {
                $end = $hand['end'];
                if (!$turning || null === $end) {
                    throw self::refused('There is still something to do first.');
                }
                if ($port !== $this->rules->portOf($hand, $end)) {
                    throw self::refused('This is not where it is expected.');
                }
                $patron = $this->rules->works[$hand['work']]['patron'];
                $pay = $this->rules->pay($hand, $end, $state->calling);
                $record = $this->rules->finished($state->calling, $hand, $end, $ms);
                $this->news->tell($record);
                $next = $task->next(null);
                $effects = new Effects(
                    purseDeltaMinor: $pay,
                    receipt: [...$receipt, 'end' => $end, 'patron' => $patron, 'total' => $pay, 'purseMinor' => $state->purseMinor + $pay],
                    ledger: [LedgerLine::silver($pay, 'patron:'.$patron)],
                    calling: $record,
                );
            }
        }
        $this->logs->saveTask($state->id, $next);
        $this->news->tell($next);

        return $this->market->settleCalling($state, $effects, $key, $now);
    }

    private static function refused(string $why): MarketRefusal
    {
        return new MarketRefusal('calling_refused', $why);
    }
}
