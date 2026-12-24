<?php

declare(strict_types=1);

namespace App\Story;

use App\Captain\CaptainStore;
use App\Company\Officers;
use App\Economy\CommandKey;
use App\Economy\Effects;
use App\Economy\LedgerLine;
use App\Faction\SignalService;
use App\Market\MarketRefusal;
use App\Market\MarketService;
use App\Movement\MovementService;
use Doctrine\DBAL\Exception\RetryableException;

/**
 * A captain's choices, finds and ornaments (docs/stories.md). Each is one transaction that locks
 * fleet standing (when a choice can move it), captain, ship, cargo and then the captain's stories.
 *
 * @phpstan-import-type Row from StoryStore
 * @phpstan-import-type CaptainRow from CaptainStore
 *
 * @phpstan-type Order array{epoch:int,encounter:string,choice:string}
 */
final class StoryBook
{
    public function __construct(
        private readonly StoryStore $store,
        private readonly StoryRules $rules,
        private readonly StoryOffers $offers,
        private readonly CaptainStore $captains,
        private readonly MovementService $pilot,
        private readonly MarketService $market,
        private readonly SignalService $signals,
    ) {
    }

    /** Puts the captain's stories in this answer, whole unless $version is the current one. */
    public function read(int $captainId, ?int $version): void
    {
        $row = $this->store->find($captainId);
        if (null === $row) {
            $this->store->open($captainId);
            $row = $this->store->find($captainId) ?? throw new \LogicException('The stories were just opened.');
        }
        $this->store->tell($row, $version);
        $this->store->tellOthers($this->rules->moves(...$this->store->others($captainId)));
    }

    /**
     * @param Order $order
     *
     * @return array<string,mixed> the receipt; a repeated command answers its first one
     */
    public function choose(int $userId, int $captainId, string $commandId, array $order): array
    {
        $key = CommandKey::of($commandId, 'story', $order);
        $choice = $this->rules->choice($order['encounter'], $order['choice']) ?? throw StoryRefusal::of('story_gone');
        $moves = isset($choice['pays']['standing']) || [] !== array_filter(array_column($choice['ends'], 'standing'));

        return $this->transaction(function () use ($userId, $captainId, $key, $order, $choice, $moves): array {
            $standing = $moves ? $this->signals->standing($userId, lock: true) : null;
            $captain = $this->captain($userId, $captainId);
            $previous = $this->captains->findReceipt($captainId, $key->commandId);
            if (null !== $previous) {
                if (!hash_equals($previous['request_hash'], $key->requestHash)) {
                    throw new MarketRefusal('idempotency_conflict', 'That order number has been used.');
                }
                $this->read($captainId, null);

                return $previous['response'];
            }
            [$ship, $pose, $at] = $this->pilot->storyPosition($captainId, $order['epoch']) ?? throw StoryRefusal::of('story_busy');
            $state = $this->market->commission($this->captains->loadLocked($captain, $captain['name'] ?? ''), $at);
            $row = $this->row($captainId);
            $others = null === $standing ? [] : $this->store->others($captainId);
            $before = $this->rules->standing($row['state'], ...$others);
            $told = $this->rules->choose($row['state'], $row['seed'], $this->offers->situation($ship, $pose, (int) $at->format('Uv')),
                ['silverMinor' => $state->purseMinor, 'hold' => $state->hold, 'officers' => array_values(array_filter($state->company->crew, static fn (string $id): bool => Officers::aboard($state->company, $id)))], $order['encounter'], $order['choice']);
            $change = 0;
            if (null !== $standing) {
                $moved = $this->rules->standing($row['state'], ...$others) - $before;
                $reputation = max(-100, min(100, $standing['reputation'] + $moved));
                $change = $reputation - $standing['reputation'];
                if (0 !== $change) {
                    $this->captains->connection()->update('fleet_standing', ['reputation' => $reputation, 'signal_sequence' => $standing['sequence'] + 1], ['user_id' => $userId]);
                }
            }
            $goods = array_filter($told['goods']);
            $party = 'story:'.$order['encounter'];
            $ledger = $told['silverMinor'] ? [LedgerLine::silver($told['silverMinor'], $party)] : [];
            $receipt = ['encounter' => $order['encounter'], 'choice' => $order['choice'], 'end' => $told['end'], 'silverMinor' => $told['silverMinor'], 'change' => $change];
            foreach ($goods as $id => $units) {
                $ledger[] = new LedgerLine('hold', $id, $units, $party);
                $receipt['good:'.$id] = $units;
            }
            $effects = new Effects(purseDeltaMinor: $told['silverMinor'], cargoDeltas: $goods ? ['hold' => $goods] : [], receipt: $receipt, ledger: $ledger);
            $answer = $this->market->settleStory($state, $effects, $key, $at, StoryRules::mostGoods($choice));
            $this->store->save($captainId, $row, done: 1);
            $this->store->tellOthers($this->rules->moves(...$others));

            return $answer;
        });
    }

    /** Looks at a named place or a great port's landmark from a ship at rest. Repeating it changes nothing. */
    public function find(int $userId, int $captainId, int $epoch, string $sight): void
    {
        $this->transaction(function () use ($userId, $captainId, $epoch, $sight): void {
            $this->captain($userId, $captainId);
            [$ship, $pose, $at] = $this->pilot->storyPosition($captainId, $epoch) ?? throw StoryRefusal::of('story_busy');
            $row = $this->row($captainId);
            if (isset($row['state']->finds[$sight])) {
                $this->store->tell($row);

                return;
            }
            $where = $this->offers->situation($ship, $pose, (int) $at->format('Uv'));
            if (null === $where->docked && !$ship['anchored'] && $pose->v > $this->rules->config['findKn'] * 1852 / 3600) {
                throw StoryRefusal::of('story_moving');
            }
            $this->rules->find($row['state'], $where, $sight);
            $this->store->save($captainId, $row, finds: 1);
        });
    }

    /**
     * What the captain puts on the ship, whole: a slot left out goes back to the yard's own.
     *
     * @param array<array-key,mixed> $chosen slot => ornament id
     */
    public function dress(int $userId, int $captainId, array $chosen): void
    {
        $this->transaction(function () use ($userId, $captainId, $chosen): void {
            $this->captain($userId, $captainId);
            $row = $this->row($captainId);
            $dress = $this->rules->dress($row['state'], $chosen);
            if ($dress === $row['dress']) {
                $this->store->tell($row);

                return;
            }
            $this->store->save($captainId, [...$row, 'dress' => $dress]);
        });
    }

    /** @return CaptainRow */
    private function captain(int $userId, int $captainId): array
    {
        $captain = $this->captains->lock($captainId, $userId) ?? throw new MarketRefusal('captain_unknown', 'Select your captain again.');
        $account = $this->captains->account($userId);
        if (null === $account || $account['suspended']) {
            throw new MarketRefusal('account_suspended', 'Account unavailable.', 403);
        }

        return [...$captain, 'name' => $captain['name'] ?? $account['name']];
    }

    /** @return Row */
    private function row(int $captainId): array
    {
        return $this->store->find($captainId, lock: true) ?? throw StoryRefusal::of('story_gone');
    }

    /**
     * @template T
     *
     * @param \Closure():T $command
     *
     * @return T
     */
    private function transaction(\Closure $command): mixed
    {
        $db = $this->captains->connection();
        $db->executeStatement('SET SESSION innodb_lock_wait_timeout = 2');
        for ($attempt = 1;; ++$attempt) {
            try {
                return $db->transactional($command);
            } catch (RetryableException) {
                $this->store->reset();
                if ($attempt >= 3) {
                    throw new MarketRefusal('busy', 'The ship is busy. Try again.', 503);
                }
                usleep(random_int(20000, 80000));
            }
        }
    }
}
