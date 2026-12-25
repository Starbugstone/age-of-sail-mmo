<?php

declare(strict_types=1);

namespace App\Market;

use App\Captain\CaptainStore;
use App\Company\Officers;
use App\Economy\CommandKey;
use App\Economy\Effects;
use App\Economy\LedgerLine;
use App\Movement\MovementData;
use App\Movement\MovementService;
use App\Movement\MovementStore;
use App\Movement\Pose;
use App\Movement\VoyageStore;
use App\Shipyard\Refits;
use Doctrine\DBAL\Exception\RetryableException;
use Psr\Clock\ClockInterface;

/**
 * Sales of provisions to outposts (docs/economy.md#outpost-provisions). An outpost only buys.
 * Lock order: captain, movement actor, voyage, hold and items, then the outpost's store, the same
 * place a market order takes its stall.
 *
 * @phpstan-import-type Outpost from OutpostRules
 * @phpstan-import-type Sighting from OutpostStore
 * @phpstan-import-type MovementRow from MovementStore
 *
 * @phpstan-type Sale array{commodity:string,units:int,epoch:int,minTotal:int}
 */
final class OutpostService
{
    public function __construct(
        private readonly OutpostStore $store,
        private readonly MarketRules $rules,
        private readonly MarketService $market,
        private readonly CaptainStore $captains,
        private readonly MovementStore $movement,
        private readonly MovementService $pilot,
        private readonly MovementData $data,
        private readonly VoyageStore $voyages,
        private readonly ClockInterface $clock,
        private readonly Officers $officers,
    ) {
    }

    /** @return array{serverTimeMs:int,entries:array<string,Sighting>} */
    public function sightings(int $userId): array
    {
        return ['serverTimeMs' => $this->nowMs(), 'entries' => $this->store->sightings($userId)];
    }

    /**
     * The captain's cargo and purse next to the stores: live while the ship lies off, else as the
     * fleet last saw them. A place never visited answers without stores.
     *
     * @return array<string,mixed>
     */
    public function board(int $userId, ?int $captainId, string $id): array
    {
        $outpost = $this->outpost($id);

        return $this->captains->connection()->transactional(function () use ($userId, $captainId, $outpost): array {
            $captainId ??= $this->captains->activeId($userId);
            $captain = null === $captainId ? null : $this->captains->snapshotOf($captainId);
            $ship = null === $captainId ? null : ($this->movement->findCaptains([$captainId])[$captainId] ?? null);
            $now = $this->nowMs();
            $live = null !== $ship && $ship['scene_id'] === $this->data->seaSceneId() && $ship['lease_until_ms'] > $now
                && $this->liesOff($ship, $ship['plan']->evaluate(min($now, $ship['plan_end_ms'])), $outpost);
            $stores = $live
                ? ['lines' => $this->store->rules->lines($outpost), 'stock' => $this->store->stocks($outpost, $now), 'observedAt' => $now]
                : ($this->store->sightings($userId)[$outpost['id']] ?? ['stock' => (object) []]);

            return [
                ...$stores,
                'serverTimeMs' => $now,
                'refits' => Refits::names(Refits::of($captain)),
                ...(null === $captain ? [] : array_filter(['berthKg' => $this->officers->spaceKg($captain->company), 'haggle' => $this->officers->haggleOffshore($captain->company, Refits::gunPairs(Refits::of($captain)))])),
                'hold' => (object) ($captain->hold ?? []),
                'purse' => $captain->purseMinor ?? $this->captains->startingGrant($userId, $captainId, $this->rules->grant()),
                'cost' => ['hold' => (object) (null === $captain ? [] : $this->captains->costs($captain->id)['hold'])],
            ];
        });
    }

    /**
     * @param Sale $sale
     *
     * @return array<string,mixed> the receipt; the same command answers it again
     */
    public function sell(int $userId, ?int $captainId, string $id, string $commandId, array $sale): array
    {
        $outpost = $this->outpost($id);
        if (!$this->rules->known($sale['commodity'])) {
            throw new MarketRefusal('unknown_goods', 'Unknown commodity.', 422);
        }
        if (!isset($this->store->rules->lines($outpost)[$sale['commodity']])) {
            throw new MarketRefusal('not_wanted', $outpost['name'].' does not buy '.mb_strtolower($this->rules->name($sale['commodity'])).'.');
        }
        $key = CommandKey::of($commandId, 'outpost', ['outpost' => $id, ...$sale]);
        $db = $this->captains->connection();
        $db->executeStatement('SET SESSION innodb_lock_wait_timeout = 2');
        for ($attempt = 1;; ++$attempt) {
            try {
                return $db->transactional(fn (): array => $this->execute($userId, $captainId, $outpost, $key, $sale));
            } catch (RetryableException) {
                if ($attempt >= 3) {
                    throw new MarketRefusal('busy', 'The boat is busy. Retry this order.', 503);
                }
                usleep(random_int(20000, 80000));
            }
        }
    }

    /**
     * @param Outpost $outpost
     * @param Sale    $sale
     *
     * @return array<string,mixed>
     */
    private function execute(int $userId, ?int $captainId, array $outpost, CommandKey $key, array $sale): array
    {
        $captain = (null === $captainId ? $this->captains->lockForUser($userId) : $this->captains->lock($captainId, $userId))
            ?? throw new MarketRefusal('helm_required', 'Rejoin the ship before landing provisions.');
        $account = $this->captains->account($userId);
        if (null === $account || $account['suspended']) {
            throw new MarketRefusal('account_suspended', 'Account unavailable.', 403);
        }
        $previous = $this->captains->findReceipt($captain['id'], $key->commandId);
        if (null !== $previous) {
            if (!hash_equals($previous['request_hash'], $key->requestHash)) {
                throw new MarketRefusal('idempotency_conflict', 'That order number has been used.');
            }

            return $previous['response'];
        }
        $ship = $this->movement->lock($captain['id']);
        $voyage = null === $ship ? null : $this->voyages->lock($ship['id']);
        $state = $this->captains->loadLocked($captain, $account['name']);
        $now = $this->nowMs();
        if (null === $ship || $ship['scene_id'] !== $this->data->seaSceneId() || $ship['lease_until_ms'] <= $now || $ship['epoch'] !== $sale['epoch'] || $ship['hull_id'] !== $state->activeHull) {
            throw new MarketRefusal('helm_required', 'Rejoin the ship before landing provisions.');
        }
        if (!$this->liesOff($ship, $this->pilot->tradingPose($ship, $voyage, $now), $outpost)) {
            throw new MarketRefusal('not_lying_off', 'Stop off '.$outpost['name'].' with sails furled and oars stowed.');
        }
        ['commodity' => $good, 'units' => $units, 'minTotal' => $least] = $sale;
        $aboard = $state->hold[$good] ?? 0;
        $name = mb_strtolower($this->rules->name($good));
        if ($aboard < $units) {
            throw new MarketRefusal('not_aboard', 0 === $aboard ? 'There is no '.$name.' aboard.' : 'Only '.$aboard.' of '.$name.' aboard.', extra: ['available' => $aboard]);
        }
        $line = $this->store->rules->lines($outpost)[$good];
        $stock = $this->store->lock($outpost, $good, function () use (&$now): int {
            return $now = $this->nowMs();
        });
        $total = $this->rules->quote($line, $stock, false, $units);
        if (null === $total) {
            $room = max(0, 2 * $line['target'] - $stock);
            throw new MarketRefusal('store_full', 0 === $room ? $outpost['crew'].' has all the '.$name.' it can store.' : $outpost['crew'].' has room for only '.$room.' more of '.$name.'. Check the new quote.', extra: ['available' => $room]);
        }
        $total = Officers::haggled($total, false, $this->officers->haggleOffshore($state->company, Refits::gunPairs(Refits::of($state))));
        if ($total < $least) {
            throw new MarketRefusal('price_changed', 'The price moved beyond your limit. Check the new quote.', extra: ['units' => $units, 'total' => $total, 'minTotal' => $this->rules->limit($total, false)]);
        }
        $counterparty = 'outpost:'.$outpost['id'];
        $cost = CostBasis::share($this->captains->costs($state->id, lock: true)['hold'][$good] ?? null, $aboard, $units);
        $effects = new Effects(
            purseDeltaMinor: $total,
            cargoDeltas: ['hold' => [$good => -$units]],
            receipt: ['outpostId' => $outpost['id'], 'outpostName' => $outpost['name'], ...$sale, 'total' => $total, 'stockAfter' => $stock + $units, 'profit' => null === $cost ? null : $total - $cost],
            ledger: [LedgerLine::silver($total, $counterparty), new LedgerLine('hold', $good, -$units, $counterparty)],
        );
        $at = \DateTimeImmutable::createFromFormat('U.v', \sprintf('%d.%03d', intdiv($now, 1000), $now % 1000), new \DateTimeZone('UTC'));
        $receipt = $this->market->settleProvisions($state, $effects, $key, $at ?: throw new \LogicException('Invalid server time.'));
        $this->store->save($outpost['id'], $good, $stock + $units, $now);
        $this->store->observe($userId, $outpost, $now);

        return $receipt;
    }

    /** @return Outpost */
    private function outpost(string $id): array
    {
        $outpost = $this->store->rules->find($id) ?? throw new MarketRefusal('outpost_unknown', 'Nobody there buys provisions.', 404);
        $reason = $this->store->rules->closed($id);
        if (null !== $reason) {
            throw new MarketRefusal('outpost_closed', $reason);
        }

        return $outpost;
    }

    /**
     * @param MovementRow $ship
     * @param Outpost     $outpost
     */
    private function liesOff(array $ship, Pose $pose, array $outpost): bool
    {
        return !$ship['anchored'] && 'furled' === $ship['intent']->sails && !$ship['intent']->rowing
            && $pose->v < 1852 / 3600 && $this->store->rules->inReach($outpost, $pose);
    }

    private function nowMs(): int
    {
        return (int) $this->clock->now()->format('Uv');
    }
}
