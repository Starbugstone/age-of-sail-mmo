<?php

declare(strict_types=1);

namespace App\Admin;

use App\Audit\AuditLog;
use App\Audit\AuditType;
use App\Captain\CaptainCatalog;
use App\Captain\CaptainStore;
use App\Economy\CommandKey;
use App\Economy\Effects;
use App\Economy\LedgerLine;
use App\Entity\User;
use App\Market\MarketRefusal;
use App\Market\MarketRules;
use App\Market\MarketService;
use App\Movement\MovementException;
use App\Movement\MovementService;
use App\Movement\MovementStore;
use App\Movement\VoyageStore;
use Doctrine\DBAL\Exception\RetryableException;
use Doctrine\ORM\EntityManagerInterface;
use Psr\Clock\ClockInterface;

/**
 * An administrator sets a captain's silver and hold (docs/captains.md#silver-and-hold-set-by-an-administrator).
 * The change is one receipt with ledger lines against "admin", as any order is, so the ledger audit still adds up.
 */
final class CaptainStores
{
    private const ATTEMPTS = 2;
    /** How long a save may follow a ship that has sailed for days without her captain. */
    private const CATCH_UP_SECONDS = 8;

    public function __construct(
        private readonly CaptainStore $captains,
        private readonly MovementStore $movement,
        private readonly MovementService $pilot,
        private readonly VoyageStore $voyages,
        private readonly MarketService $market,
        private readonly MarketRules $rules,
        private readonly CaptainCatalog $catalog,
        private readonly AuditLog $audit,
        private readonly EntityManagerInterface $em,
        private readonly ClockInterface $clock,
    ) {
    }

    /**
     * What the form shows. Null for a captain of another account or none.
     *
     * @return array{id: int, name: string, revision: int, purseMinor: int, capacityKg: int, usedKg: int, goods: list<array{id: string, name: string, unitMassKg: int, units: int}>}|null
     */
    public function view(int $userId, int $captainId): ?array
    {
        return $this->captains->connection()->transactional(function () use ($userId, $captainId): ?array {
            $captain = $this->captains->oneForUser($userId, $captainId);
            if (null === $captain) {
                return null;
            }
            $state = $this->captains->snapshotOf($captainId);
            $hold = $state->hold ?? [];
            $goods = array_map(fn (string $id): array => [
                'id' => $id,
                'name' => $this->catalog->commodity($id)['name'] ?? $id,
                'unitMassKg' => $this->rules->unitMassKg($id),
                'units' => $hold[$id] ?? 0,
            ], $this->rules->cargo());
            usort($goods, static fn (array $a, array $b): int => [0 === $a['units'], $a['name']] <=> [0 === $b['units'], $b['name']]);

            return [
                'id' => $captainId,
                'name' => $captain['name'],
                'revision' => $captain['revision'],
                'purseMinor' => $state->purseMinor ?? $this->rules->grant(),
                'capacityKg' => $this->catalog->cargoCapacityKg($captain['activeHull'], null === $state ? [] : array_keys($state->items))
                    - (null === $state ? 0 : $this->catalog->officers()->spaceKg($state->company)),
                'usedKg' => $this->rules->mass($hold),
                'goods' => $goods,
            ];
        });
    }

    /**
     * Sets the purse and the units of each good in $hold. A good that $hold does not name keeps its units.
     * $seen is the captain's revision on the form: a captain who has traded since is left alone. It also names the
     * command, so the same form sent twice changes the captain once.
     *
     * @param array<string, int> $hold
     *
     * @return bool whether anything changed
     *
     * @throws MarketRefusal
     */
    public function set(User $admin, User $user, int $captainId, int $seen, int $purseMinor, array $hold): bool
    {
        if ($purseMinor < 0 || $purseMinor > Effects::MAX_BALANCE) {
            throw new MarketRefusal('invalid_amount', 'Enter an amount of silver from 0 to 10,000,000,000.', 422);
        }
        foreach ($hold as $good => $units) {
            if (!$this->rules->known($good) || $units < 0 || $units > Effects::MAX_UNITS) {
                throw new MarketRefusal('invalid_cargo', 'Enter whole units of a listed good.', 422);
            }
        }
        ksort($hold);
        $key = CommandKey::of('server:stores:'.$seen, 'admin_stores', ['purseMinor' => $purseMinor, 'hold' => $hold]);
        $db = $this->captains->connection();
        $db->executeStatement('SET SESSION innodb_lock_wait_timeout = 2');
        try {
            $this->pilot->catchUp($captainId, self::CATCH_UP_SECONDS);
            for ($attempt = 1;; ++$attempt) {
                try {
                    return $db->transactional(fn (): bool => $this->apply($admin, $user, $captainId, $seen, $purseMinor, $hold, $key));
                } catch (RetryableException) {
                    // A conflict while the audit row was written closes the entity manager.
                    if ($attempt >= self::ATTEMPTS || !$this->em->isOpen()) {
                        throw new MarketRefusal('busy', 'This captain was busy, so nothing was changed. Try again.', 503);
                    }
                }
            }
        } catch (MovementException $e) {
            throw new MarketRefusal($e->errorCode, 'Nothing was changed. '.$e->getMessage(), $e->status);
        }
    }

    /** @param array<string, int> $hold */
    private function apply(User $admin, User $user, int $captainId, int $seen, int $purseMinor, array $hold, CommandKey $key): bool
    {
        // The audit row at the end refers to both accounts. An account deletion locks its account before the captain.
        $this->captains->connection()->fetchFirstColumn('SELECT id FROM user_account WHERE id IN (?, ?) ORDER BY id LOCK IN SHARE MODE', [$admin->getId(), $user->getId()]);
        $captain = $this->captains->lock($captainId, (int) $user->getId()) ?? throw new MarketRefusal('captain_unknown', 'This account has no such captain.', 404);
        $previous = $this->captains->findReceipt($captainId, $key->commandId);
        if (null !== $previous && hash_equals($previous['request_hash'], $key->requestHash)) {
            return true;
        }
        if ($captain['revision'] !== $seen) {
            throw new MarketRefusal('captain_changed', 'This captain\'s silver, cargo or gear has changed since the page was opened. Check the new values and save again.');
        }
        $ship = $this->movement->lock($captainId);
        if (null !== $ship) {
            $this->voyages->lock($ship['id']);
            if (0 === $captain['revision'] && MarketService::HULL !== $ship['hull_id']) {
                // Before the first trade a ship can be a trial hull, which this change would swap for the captain's own at sea.
                throw new MarketRefusal('trial_hull', 'This captain is trying out another ship and has not traded yet. Save again once that voyage has ended and they have joined with their own ship.');
            }
        }
        $now = $this->clock->now()->setTimezone(new \DateTimeZone('UTC'));
        $state = $this->captains->loadLocked($captain, $user->getDisplayName());
        $purseBefore = 0 === $state->revision ? $this->rules->grant() : $state->purseMinor;

        $silver = $purseMinor - $purseBefore;
        $receipt = ['silverMinor' => $silver, 'purseMinor' => $purseMinor];
        $ledger = 0 === $silver ? [] : [LedgerLine::silver($silver, 'admin')];
        $deltas = $changes = [];
        foreach ($hold as $good => $units) {
            $before = $state->hold[$good] ?? 0;
            if ($units === $before) {
                continue;
            }
            $deltas[$good] = $units - $before;
            $receipt['good:'.$good] = $deltas[$good];
            $ledger[] = new LedgerLine('hold', $good, $deltas[$good], 'admin');
            $changes[] = \sprintf('%s %d → %d', $good, $before, $units);
        }
        if ([] === $ledger) {
            return false;
        }
        // Before the first trade this pays the starting purse and hands over the starter hull.
        $state = $this->market->commission($state, $now);
        $this->market->settleStores($state, new Effects(purseDeltaMinor: $silver, cargoDeltas: $deltas ? ['hold' => $deltas] : [], receipt: $receipt, ledger: $ledger), $key, $now);
        $currency = $this->catalog->economy()->currency;
        $this->audit->record(AuditType::ADMIN_CAPTAIN_STORES, $admin, $user, [
            'captain' => $state->name,
            ...(0 === $silver ? [] : ['purse' => $currency->format($purseBefore).' → '.$currency->format($purseMinor)]),
            ...self::lines($changes),
        ]);
        $this->em->flush();

        return true;
    }

    /**
     * The event log cuts a value at 200 characters, so a long list goes on in "hold 2" and further.
     *
     * @param list<string> $changes
     *
     * @return array<string, string>
     */
    private static function lines(array $changes): array
    {
        $lines = [];
        foreach ($changes as $change) {
            $last = array_key_last($lines);
            if (null !== $last && mb_strlen($lines[$last]) + mb_strlen($change) + 2 <= 200) {
                $lines[$last] .= ', '.$change;
            } else {
                $lines[null === $last ? 'hold' : 'hold '.(\count($lines) + 1)] = $change;
            }
        }

        return $lines;
    }
}
