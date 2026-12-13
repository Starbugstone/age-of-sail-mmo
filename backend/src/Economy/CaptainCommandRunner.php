<?php

declare(strict_types=1);

namespace App\Economy;

use App\Captain\CaptainCatalog;
use App\Captain\CaptainLocation;
use App\Captain\CaptainStore;
use Doctrine\DBAL\Exception\RetryableException;
use Psr\Clock\ClockInterface;

/**
 * Runs one captain command in one short transaction (backend/README.md#command-runner):
 *
 *  1. lock the captain row (the lock root; none: 404 captain_missing);
 *  2. re-read the account: suspended since sign-in means 403 account_suspended;
 *  3. look the command key up under the root lock: same hash replays, another hash is a conflict;
 *  4. ask CaptainLocation where the captain is moored (locking read);
 *  5. lock berth claim, ship items and cargo, in that order;
 *  6. Command::decide() (pure); a Rejection writes nothing;
 *  7. write the captain rows, then insert the receipt and the ledger lines; commit.
 *
 * A deadlock or lock wait timeout rolls the attempt back; the runner tries up to MAX_ATTEMPTS
 * times with 20 to 80 ms of jitter, then answers 503 busy and the client retries the same key.
 */
final class CaptainCommandRunner
{
    public const MAX_ATTEMPTS = 3;

    /** @var \Closure(int): void */
    private \Closure $sleepMs;

    public function __construct(
        private readonly CaptainStore $store,
        private readonly CaptainLocation $location,
        private readonly CaptainCatalog $catalog,
        private readonly Ledger $ledger,
        private readonly ClockInterface $clock,
        private readonly int $economyLockWaitSeconds,
    ) {
        $this->sleepMs = static function (int $ms): void {
            usleep($ms * 1000);
        };
    }

    /**
     * Copy that waits between attempts with $sleepMs instead of usleep(), for tests.
     *
     * @param \Closure(int): void $sleepMs
     */
    public function withSleep(\Closure $sleepMs): self
    {
        $copy = clone $this;
        $copy->sleepMs = $sleepMs;

        return $copy;
    }

    /**
     * @param CommandKey|null  $key  idempotency key; required when the command writes a receipt
     * @param CaptainSeed|null $seed insert the captain row first when the account has none (creation only)
     *
     * @throws CommandAborted
     */
    public function run(int $userId, Command $command, ?CommandKey $key = null, ?CaptainSeed $seed = null): CommandOutcome
    {
        $db = $this->store->connection();
        for ($attempt = 1;; ++$attempt) {
            try {
                $db->executeStatement('SET SESSION innodb_lock_wait_timeout = '.max(1, $this->economyLockWaitSeconds));

                return $db->transactional(fn (): CommandOutcome => $this->attempt($userId, $command, $key, $seed));
            } catch (RetryableException $e) {
                if ($attempt >= self::MAX_ATTEMPTS) {
                    throw CommandAborted::busy();
                }
                ($this->sleepMs)(random_int(20, 80));
            }
        }
    }

    private function attempt(int $userId, Command $command, ?CommandKey $key, ?CaptainSeed $seed): CommandOutcome
    {
        $now = $this->clock->now()->setTimezone(new \DateTimeZone('UTC'));
        $nowMs = (int) $now->format('Uv');

        $created = null !== $seed && $this->store->seed($userId, $seed->look, $seed->activeHull, $now);
        $captain = $this->store->lockForUser($userId) ?? throw CommandAborted::captainMissing();
        $account = $this->store->account($userId);
        if (null === $account || $account['suspended']) {
            throw CommandAborted::accountSuspended();
        }

        if (null !== $key) {
            $receipt = $this->store->findReceipt($captain['id'], $key->commandId);
            if (null !== $receipt) {
                $state = $this->store->loadLocked($captain, $account['name']);
                if (!hash_equals($receipt['request_hash'], $key->requestHash)) {
                    return new CommandOutcome($state, new Rejection('idempotency_conflict', 'This command id was already used for a different command.'));
                }

                return new CommandOutcome($state, receipt: $receipt['response'], replayed: true);
            }
        }

        $berth = $this->location->dockedSettlement($userId);
        $state = $this->store->loadLocked($captain, $account['name']);
        $decision = $command->decide($state, $berth, $this->catalog, $nowMs);
        if ($decision instanceof Rejection) {
            return new CommandOutcome($state, $decision);
        }
        if ($decision->isEmpty()) {
            return new CommandOutcome($state, created: $created);
        }
        try {
            $next = $decision->applyTo($state);
        } catch (\DomainException) {
            return new CommandOutcome($state, new Rejection('balance_out_of_range', 'That would take a balance out of its allowed range.'));
        }

        $this->store->write($state, $next, $decision, $now);
        $response = null;
        if (null !== $decision->receipt) {
            if (null === $key) {
                throw new \LogicException(\sprintf('Command "%s" writes a receipt and needs a command key.', $command->name()));
            }
            $response = [
                ...$decision->receipt,
                'commandId' => $key->commandId,
                'kind' => $command->name(),
                'appliedAtMs' => $nowMs,
                'revisionAfter' => $next->revision,
            ];
            $receiptId = $this->store->insertReceipt($state->id, $key, $command->name(), $response, $next->revision, $now);
            $this->ledger->append($state, $receiptId, $decision->ledger, $now);
        }

        return new CommandOutcome($next, receipt: $response, created: $created);
    }
}
