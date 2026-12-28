<?php

declare(strict_types=1);

namespace App\Captain;

use App\Calling\CallingRecord;
use App\Company\CompanyState;
use App\Economy\CommandKey;
use App\Economy\Effects;
use App\Economy\FleetBank;
use App\Market\MarketBook;
use Doctrine\DBAL\Connection;
use Doctrine\DBAL\Exception\UniqueConstraintViolationException;
use Symfony\Component\DependencyInjection\Attribute\AutowireServiceClosure;

/**
 * DBAL access to captain, captain_cargo and captain_ship_item. An account may have several
 * captains; methods taking a user id act on its active captain (docs/captains.md). Locking reads follow the global
 * lock order (backend/README.md#lock-order): captain first, then ship items and cargo, then
 * inserts. Writers run inside CaptainCommandRunner's or MarketService's transaction.
 *
 * @phpstan-type Costs array{hold:array<string,int|null>,entrepot:array<string,int|null>}
 * @phpstan-type CaptainRow array{id: int, user_id: int, name: string|null, home_port: string|null, purse_minor: int, active_hull: string, look: array<string, string|bool>, guide_enabled: bool, guide_oil_units: int, guide_stored_oil_units: int, guide_profit_minor: int, company: CompanyState, calling: CallingRecord, revision: int, created_at: \DateTimeImmutable}
 * @phpstan-type ReceiptRow array{id: int, command: string, request_hash: string, response: array<string, mixed>, revision_after: int}
 */
final class CaptainStore
{
    private const DATETIME = 'Y-m-d H:i:s';

    /** @param (\Closure(): MarketBook)|null $book built only for a new captain, since every call reads captains */
    public function __construct(private readonly Connection $db, #[AutowireServiceClosure(MarketBook::class)] private readonly ?\Closure $book = null)
    {
    }

    public function connection(): Connection
    {
        return $this->db;
    }

    /**
     * Makes sure the account has an active captain, inserting a first one (empty purse, no name:
     * it sails under the account's display name, at the chart spawn) when it has none. Returns
     * true when this call created it. Runs inside the caller's transaction: an account without a
     * captain is locked (user_account before captain, the order an account deletion takes), so
     * two first requests create one captain. A registered ship sailed before the account had a
     * captain is adopted by it.
     *
     * @param array<string, string|bool> $look
     */
    public function seed(int $userId, array $look, string $hull, \DateTimeImmutable $now): bool
    {
        if (null !== $this->activeId($userId)) {
            return false;
        }
        $active = $this->db->fetchOne('SELECT active_captain_id FROM user_account WHERE id = ? FOR UPDATE', [$userId]);
        if (false === $active || null !== $active) {
            return false;
        }
        $id = $this->insert($userId, null, null, $look, $hull, $now);
        $this->db->executeStatement('UPDATE movement_actor SET captain_id = ? WHERE user_id = ? AND captain_id IS NULL ORDER BY id LIMIT 1', [$id, $userId]);

        return true;
    }

    /**
     * Commissions one more captain for the account and makes it the active one, in one
     * transaction under the account row lock, so concurrent requests cannot pass the limit. The
     * captain sails its first join from $homePort. The name must be free (uniq_captain_name).
     *
     * @param array<string, string|bool> $look
     *
     * @return array{int, bool} captain id and whether this request created it
     *
     * @throws CaptainRefusal
     */
    public function commission(FleetBank $bank, CommandKey $key, int $userId, string $name, string $homePort, int $limit, array $look, string $hull, ?int $expectedCost, \DateTimeImmutable $now): array
    {
        return $this->db->transactional(function () use ($bank, $key, $userId, $name, $homePort, $limit, $look, $hull, $expectedCost, $now): array {
            if (false === $this->db->fetchOne('SELECT id FROM user_account WHERE id = ? FOR UPDATE', [$userId])) {
                throw new CaptainRefusal('account_missing', 'This account no longer exists.');
            }
            $previous = $this->db->fetchAssociative("SELECT r.captain_id, r.request_hash FROM captain c JOIN action_receipt r ON r.captain_id = c.id WHERE c.user_id = ? AND r.command_id = ? AND r.command = 'commission'", [$userId, $key->commandId]);
            if (false !== $previous) {
                if (!hash_equals($previous['request_hash'], $key->requestHash)) {
                    throw new CaptainRefusal('idempotency_conflict', 'Reload the commission form.');
                }

                return [(int) $previous['captain_id'], false];
            }
            $count = $this->count($userId);
            if ($count >= $limit) {
                throw new CaptainRefusal('captain_limit', \sprintf('This account already has its %d captain%s.', $limit, 1 === $limit ? '' : 's'));
            }
            if ($this->nameTaken($name, $userId)) {
                throw new CaptainRefusal('name_taken', 'Another captain already sails under that name.');
            }
            $cost = $bank->costFor($count);
            if (null !== $expectedCost && $cost !== $expectedCost) {
                throw new CaptainRefusal('price_changed', 'The commissioning fee has changed. Check the new price before ordering.');
            }
            if ($cost > 0) {
                $missing = $cost - $bank->lock($userId);
                if ($missing > 0) {
                    throw new CaptainRefusal('bank_short', \sprintf('Deposit %d.%02d more silver in the fleet bank.', intdiv($missing, 100), $missing % 100));
                }
            }
            try {
                $id = $this->insert($userId, $name, $homePort, $look, $hull, $now);
            } catch (UniqueConstraintViolationException) {
                throw new CaptainRefusal('name_taken', 'Another captain already sails under that name.');
            }

            $receipt = $this->insertReceipt($id, $key, 'commission', ['kind' => 'commission', 'commandId' => $key->commandId, 'captainId' => $id, 'costMinor' => $cost, 'appliedAtMs' => (int) $now->format('Uv'), 'revisionAfter' => 0], 0, $now);
            if ($cost > 0) {
                $bank->post($userId, $receipt, -$cost, 'sink:commission');
            }

            return [$id, true];
        });
    }

    /**
     * Makes $captainId the account's active captain. One statement: it changes nothing unless the
     * captain belongs to the account. Commands already holding the previous captain's lock finish
     * on that captain. Returns false for a captain of another account or none.
     */
    public function activate(int $userId, int $captainId): bool
    {
        if (false === $this->db->fetchOne('SELECT id FROM captain WHERE id = ? AND user_id = ?', [$captainId, $userId])) {
            return false;
        }
        $this->db->executeStatement('UPDATE user_account SET active_captain_id = ? WHERE id = ?', [$captainId, $userId]);

        return true;
    }

    /** The account's active captain id, plain read; null before its first captain. */
    public function activeId(int $userId): ?int
    {
        $id = $this->db->fetchOne('SELECT active_captain_id FROM user_account WHERE id = ?', [$userId]);

        return false === $id || null === $id ? null : (int) $id;
    }

    public function admiral(int $userId): ?int
    {
        $id = $this->db->fetchOne('SELECT MIN(id) FROM captain WHERE user_id = ?', [$userId]);

        return null === $id ? null : (int) $id;
    }

    public function owns(int $captainId, int $userId): bool
    {
        return false !== $this->db->fetchOne('SELECT 1 FROM captain WHERE id = ? AND user_id = ?', [$captainId, $userId]);
    }

    /**
     * Read purse, goods and acquisition costs in one snapshot. The left join keeps an
     * empty hold distinct from a captain still waiting for the starting grant.
     *
     * @return array{hold:array<string,int>, cost:array<string,int|null>, purse:int|null}
     */
    public function holdForUser(int $userId, ?int $captainId): array
    {
        $rows = $this->db->fetchAllAssociative(
            "SELECT c.purse_minor, g.commodity_id, g.units, g.cost_minor
             FROM captain c JOIN user_account u ON u.id = c.user_id
             LEFT JOIN captain_cargo g ON g.captain_id = c.id AND g.store = 'hold'
             WHERE c.user_id = ? AND c.id = COALESCE(?, u.active_captain_id) AND c.revision > 0
             ORDER BY g.commodity_id",
            [$userId, $captainId],
        );
        $hold = $cost = [];
        foreach ($rows as $row) {
            if (null !== $row['commodity_id']) {
                $id = (string) $row['commodity_id'];
                $hold[$id] = (int) $row['units'];
                $cost[$id] = null === $row['cost_minor'] ? null : (int) $row['cost_minor'];
            }
        }

        return ['hold' => $hold, 'cost' => $cost, 'purse' => [] === $rows ? null : (int) $rows[0]['purse_minor']];
    }

    /** @return array<string, string|bool>|null Includes new captains still waiting for the starting grant. */
    public function lookForUser(int $userId, ?int $captainId): ?array
    {
        $look = $this->db->fetchOne(
            'SELECT c.look FROM captain c JOIN user_account u ON u.id = c.user_id WHERE c.user_id = ? AND c.id = COALESCE(?, u.active_captain_id)',
            [$userId, $captainId],
        );

        return false === $look ? null : self::decodeLook((string) $look);
    }

    public function count(int $userId): int
    {
        return (int) $this->db->fetchOne('SELECT COUNT(*) FROM captain WHERE user_id = ?', [$userId]);
    }

    /**
     * A captain's name is the one other players see: it must differ from every other captain and
     * from every other account's display name (an account's first captain sails under it).
     */
    public function nameTaken(string $name, int $userId): bool
    {
        return false !== $this->db->fetchOne(
            'SELECT 1 FROM captain WHERE name = ? UNION ALL SELECT 1 FROM user_account WHERE display_name = ? AND id <> ? LIMIT 1',
            [$name, $name, $userId],
        );
    }

    /**
     * The account's captains, oldest first, with their ship rows (no locks). Read-only, for the
     * captains page.
     *
     * @return list<array{id: int, name: string, homePort: string|null, revision: int, purseMinor: int, activeHull: string, createdAt: \DateTimeImmutable, refits: int, actorId: int|null}>
     */
    public function listForUser(int $userId): array
    {
        return array_map(static fn (array $r): array => self::listed($r), $this->db->fetchAllAssociative(
            'SELECT c.id, COALESCE(c.name, u.display_name) AS captain_name, c.home_port, c.revision, c.purse_minor, c.active_hull, c.created_at, m.id AS actor_id, m.refits
             FROM captain c JOIN user_account u ON u.id = c.user_id LEFT JOIN movement_actor m ON m.captain_id = c.id
             WHERE c.user_id = ? ORDER BY c.id',
            [$userId],
        ));
    }

    /**
     * One captain of the account as listForUser() gives it, with its look, or null for a captain
     * of another account or none. One plain read: the ownership check is in the WHERE clause.
     *
     * @return array{id: int, name: string, homePort: string|null, revision: int, purseMinor: int, activeHull: string, createdAt: \DateTimeImmutable, refits: int, actorId: int|null, look: array<string, string|bool>}|null
     */
    public function oneForUser(int $userId, int $captainId): ?array
    {
        $row = $this->db->fetchAssociative(
            'SELECT c.id, COALESCE(c.name, u.display_name) AS captain_name, c.home_port, c.revision, c.purse_minor, c.active_hull, c.created_at, c.look, m.id AS actor_id, m.refits
             FROM captain c JOIN user_account u ON u.id = c.user_id LEFT JOIN movement_actor m ON m.captain_id = c.id
             WHERE c.id = ? AND c.user_id = ?',
            [$captainId, $userId],
        );

        return false === $row ? null : [...self::listed($row), 'look' => self::decodeLook((string) $row['look'])];
    }

    /** A captain's home port, or null for the chart spawn. Plain read. */
    public function homePort(int $captainId): ?string
    {
        $port = $this->db->fetchOne('SELECT home_port FROM captain WHERE id = ?', [$captainId]);

        return false === $port || null === $port ? null : (string) $port;
    }

    /** @param array<string, string|bool> $look */
    private function insert(int $userId, ?string $name, ?string $homePort, array $look, string $hull, \DateTimeImmutable $now): int
    {
        $this->db->executeStatement(
            'INSERT INTO captain (user_id, name, home_port, purse_minor, active_hull, look, guide_enabled, guide_oil_units, guide_stored_oil_units, guide_profit_minor, revision, created_at, updated_at)
             VALUES (?, ?, ?, 0, ?, ?, 1, 0, 0, 0, 0, ?, ?)',
            [$userId, $name, $homePort, $hull, json_encode($look, \JSON_THROW_ON_ERROR), $now->format(self::DATETIME), $now->format(self::DATETIME)],
        );
        $id = (int) $this->db->lastInsertId();
        if (null !== $homePort && null !== $this->book) {
            $book = ($this->book)();
            $ports = $book->seeds($homePort);
            sort($ports);
            foreach ($ports as $port) {
                $book->observe($userId, $port, (int) $now->format('Uv'), 'seeded');
            }
        }
        $this->db->executeStatement('UPDATE user_account SET active_captain_id = ? WHERE id = ?', [$id, $userId]);

        return $id;
    }

    /**
     * Lock root of every captain-scoped mutation on the account's active captain. Must be the
     * first lock a transaction takes. The active captain id is a plain read: a switch that lands
     * after it leaves this transaction on the captain it locked.
     *
     * @return CaptainRow|null
     */
    public function lockForUser(int $userId): ?array
    {
        $id = $this->activeId($userId);

        return null === $id ? null : $this->lock($id, $userId);
    }

    /**
     * The lock root for one captain of the account, by id (voyage commands of the ship a tab
     * sails, whichever captain is active now).
     *
     * @return CaptainRow|null
     */
    public function lock(int $captainId, int $userId, bool $skipLocked = false): ?array
    {
        $row = $this->db->fetchAssociative('SELECT * FROM captain WHERE id = ? AND user_id = ? FOR UPDATE'.($skipLocked ? ' SKIP LOCKED' : ''), [$captainId, $userId]);

        return false === $row ? null : self::captainRow($row);
    }

    /** @return array{name: string, suspended: bool}|null plain read: never locks user_account */
    public function account(int $userId): ?array
    {
        $row = $this->db->fetchAssociative('SELECT display_name, suspended_at FROM user_account WHERE id = ?', [$userId]);

        return false === $row ? null : ['name' => (string) $row['display_name'], 'suspended' => null !== $row['suspended_at']];
    }

    /**
     * Where this captain last bought, sold, hired or repaired. Read from the newest receipt backwards, under
     * the captain lock: a plain read could miss a trade committed while the caller waited for that lock.
     */
    public function lastBusinessPort(int $captainId): ?string
    {
        $port = $this->db->fetchOne("SELECT JSON_VALUE(response, '$.settlementId') FROM action_receipt WHERE captain_id = ? AND command IN ('market', 'company', 'repair') ORDER BY id DESC LIMIT 1 FOR UPDATE", [$captainId]);

        return \is_string($port) ? $port : null;
    }

    /** @return ReceiptRow|null */
    public function findReceipt(int $captainId, string $commandId): ?array
    {
        $row = $this->db->fetchAssociative(
            'SELECT id, command, request_hash, response, revision_after FROM action_receipt WHERE captain_id = ? AND command_id = ? FOR UPDATE',
            [$captainId, $commandId],
        );
        if (false === $row) {
            return null;
        }
        $response = json_decode((string) $row['response'], true, 32, \JSON_THROW_ON_ERROR);

        return [
            'id' => (int) $row['id'],
            'command' => (string) $row['command'],
            'request_hash' => (string) $row['request_hash'],
            'response' => \is_array($response) ? $response : [],
            'revision_after' => (int) $row['revision_after'],
        ];
    }

    /**
     * Reads the rest of the captain with locking reads, in lock order, after lockForUser().
     *
     * @param CaptainRow $captain
     */
    public function loadLocked(array $captain, string $name): CaptainState
    {
        return $this->loadLockedWithCosts($captain, $name)[0];
    }

    /**
     * @param CaptainRow $captain
     *
     * @return array{CaptainState,Costs}
     */
    public function loadLockedWithCosts(array $captain, string $name): array
    {
        return $this->contents($captain, $captain['name'] ?? $name, true);
    }

    /** Consistent read of the account's active captain without locks, for bootstrap and views. Never writes. */
    public function snapshot(int $userId): ?CaptainState
    {
        $id = $this->activeId($userId);

        return null === $id ? null : $this->snapshotOf($id);
    }

    /** Consistent read of one captain by id without locks. Null before its first commission. */
    public function snapshotOf(int $captainId): ?CaptainState
    {
        return $this->snapshotWithCosts($captainId)[0];
    }

    /** @return array{CaptainState|null,Costs} */
    public function snapshotWithCosts(?int $captainId): array
    {
        if (null === $captainId) {
            return [null, ['hold' => [], 'entrepot' => []]];
        }

        return $this->db->isTransactionActive()
            ? $this->readSnapshot($captainId)
            : $this->db->transactional(fn (): array => $this->readSnapshot($captainId));
    }

    /** @return array{CaptainState|null,Costs} */
    private function readSnapshot(int $captainId): array
    {
        $row = $this->db->fetchAssociative('SELECT c.*, u.display_name FROM captain c JOIN user_account u ON u.id = c.user_id WHERE c.id = ?', [$captainId]);
        if (false === $row || 0 === (int) $row['revision']) {
            return [null, ['hold' => [], 'entrepot' => []]];
        }
        $captain = self::captainRow($row);

        return $this->contents($captain, $captain['name'] ?? (string) $row['display_name'], false);
    }

    /**
     * @param CaptainRow $captain
     *
     * @return array{CaptainState,Costs}
     */
    private function contents(array $captain, string $name, bool $lock): array
    {
        $id = $captain['id'];
        $suffix = $lock ? ' FOR UPDATE' : '';
        $items = $this->db->fetchAllKeyValue('SELECT item_id, price_paid_minor FROM captain_ship_item WHERE captain_id = ? ORDER BY item_id'.$suffix, [$id]);
        $cargo = $this->db->fetchAllAssociative('SELECT store, commodity_id, units, cost_minor FROM captain_cargo WHERE captain_id = ? ORDER BY store, commodity_id'.$suffix, [$id]);

        return [self::state($captain, $name, $items, $cargo), self::cargoCosts($cargo)];
    }

    /** Current revision of the active captain without loading it; null without a commissioned captain. */
    public function revision(int $userId): ?int
    {
        $revision = $this->db->fetchOne('SELECT c.revision FROM captain c JOIN user_account u ON u.active_captain_id = c.id WHERE u.id = ? AND c.user_id = u.id', [$userId]);

        return false === $revision || 0 === (int) $revision ? null : (int) $revision;
    }

    /**
     * The active captain's receipts, newest first, with the silver each moved. Read-only.
     * Returns null when the account has no commissioned captain.
     *
     * @return list<array{id: int, command: string, response: array<string, mixed>, createdAt: \DateTimeImmutable, silverDeltaMinor: int}>|null
     */
    public function receipts(int $userId, ?int $beforeId, int $limit): ?array
    {
        $captainId = $this->db->fetchOne('SELECT c.id FROM captain c JOIN user_account u ON u.active_captain_id = c.id WHERE u.id = ? AND c.user_id = u.id AND c.revision > 0', [$userId]);

        return false === $captainId ? null : $this->receiptsOf((int) $captainId, $beforeId, $limit);
    }

    /**
     * One captain's receipts, newest first, at most 50. Read-only; the caller checks that the
     * captain belongs to the account.
     *
     * @return list<array{id: int, command: string, response: array<string, mixed>, createdAt: \DateTimeImmutable, silverDeltaMinor: int}>
     */
    public function receiptsOf(int $captainId, ?int $beforeId, int $limit): array
    {
        $rows = $this->db->fetchAllAssociative(
            "SELECT r.id, r.command, r.response, r.created_at,
                    (SELECT COALESCE(SUM(l.delta), 0) FROM ledger_entry l WHERE l.receipt_id = r.id AND l.account = 'purse') AS silver
             FROM action_receipt r WHERE r.captain_id = ? AND r.id < ? ORDER BY r.id DESC LIMIT ".max(1, min($limit, 50)),
            [$captainId, $beforeId ?? \PHP_INT_MAX],
        );

        return array_map(static function (array $r): array {
            $response = json_decode((string) $r['response'], true, 32, \JSON_THROW_ON_ERROR);

            return [
                'id' => (int) $r['id'],
                'command' => (string) $r['command'],
                'response' => \is_array($response) ? $response : [],
                'createdAt' => new \DateTimeImmutable((string) $r['created_at'], new \DateTimeZone('UTC')),
                'silverDeltaMinor' => (int) $r['silver'],
            ];
        }, $rows);
    }

    /**
     * Owned hulls and outfits with their acquisition time, for the account page. Read-only.
     *
     * @return list<array{itemId: string, pricePaidMinor: int, acquiredAt: \DateTimeImmutable}>
     */
    public function items(int $captainId): array
    {
        return array_map(static fn (array $r): array => [
            'itemId' => (string) $r['item_id'],
            'pricePaidMinor' => (int) $r['price_paid_minor'],
            'acquiredAt' => new \DateTimeImmutable((string) $r['acquired_at'], new \DateTimeZone('UTC')),
        ], $this->db->fetchAllAssociative('SELECT item_id, price_paid_minor, acquired_at FROM captain_ship_item WHERE captain_id = ? ORDER BY acquired_at, item_id', [$captainId]));
    }

    /**
     * What each store's cargo cost in soldi (captain_cargo.cost_minor), null where no cost was recorded. An order
     * passes $lock: it may have waited for another one, and a plain read would still show the costs from before the wait.
     *
     * @return array{hold: array<string, int|null>, entrepot: array<string, int|null>}
     */
    public function costs(int $captainId, bool $lock = false): array
    {
        return self::cargoCosts($this->db->fetchAllAssociative('SELECT store, commodity_id, cost_minor FROM captain_cargo WHERE captain_id = ? ORDER BY store, commodity_id'.($lock ? ' FOR UPDATE' : ''), [$captainId]));
    }

    /**
     * @param list<array<string,mixed>> $cargo
     *
     * @return Costs
     */
    private static function cargoCosts(array $cargo): array
    {
        $costs = ['hold' => [], 'entrepot' => []];
        foreach ($cargo as $row) {
            $costs['entrepot' === (string) $row['store'] ? 'entrepot' : 'hold'][(string) $row['commodity_id']] = null === $row['cost_minor'] ? null : (int) $row['cost_minor'];
        }

        return $costs;
    }

    /** Sets the cost of a cargo row that write() kept; a deleted row needs nothing. */
    public function setCost(int $captainId, string $store, string $commodity, ?int $cost): void
    {
        $this->db->executeStatement('UPDATE captain_cargo SET cost_minor = ? WHERE captain_id = ? AND store = ? AND commodity_id = ?', [$cost, $captainId, $store, $commodity]);
    }

    /** Writes the difference between $prev and $next that $effects describes. */
    public function write(CaptainState $prev, CaptainState $next, Effects $effects, \DateTimeImmutable $now): void
    {
        $this->db->executeStatement(
            'UPDATE captain SET purse_minor = ?, active_hull = ?, look = ?, guide_enabled = ?, guide_oil_units = ?, guide_stored_oil_units = ?,
               guide_profit_minor = ?, company = ?, calling = ?, revision = ?, updated_at = ? WHERE id = ? AND revision = ?',
            [
                $next->purseMinor, $next->activeHull, json_encode($next->look, \JSON_THROW_ON_ERROR), (int) $next->guideEnabled,
                $next->guideOilUnits, $next->guideStoredOilUnits, $next->guideProfitMinor, self::company($next->company), 0 === $next->calling->rev ? null : json_encode($next->calling, \JSON_THROW_ON_ERROR), $next->revision, $now->format(self::DATETIME),
                $next->id, $prev->revision,
            ],
        );
        foreach ($effects->cargoDeltas as $store => $deltas) {
            foreach (array_keys($deltas) as $commodity) {
                $units = $next->cargo($store)[$commodity] ?? 0;
                if (0 === $units) {
                    $this->db->executeStatement('DELETE FROM captain_cargo WHERE captain_id = ? AND store = ? AND commodity_id = ?', [$next->id, $store, $commodity]);
                } else {
                    $this->db->executeStatement(
                        'INSERT INTO captain_cargo (captain_id, store, commodity_id, units) VALUES (?, ?, ?, ?) ON DUPLICATE KEY UPDATE units = VALUES(units)',
                        [$next->id, $store, $commodity, $units],
                    );
                }
            }
        }
        foreach ($effects->itemsAdded as $grant) {
            $this->db->executeStatement(
                'INSERT INTO captain_ship_item (captain_id, item_id, price_paid_minor, acquired_at) VALUES (?, ?, ?, ?)',
                [$next->id, $grant->itemId, $grant->pricePaidMinor, $now->format(self::DATETIME)],
            );
        }
    }

    public function companyOf(int $captainId): CompanyState
    {
        $json = $this->db->fetchOne('SELECT company FROM captain WHERE id = ?', [$captainId]);

        return CompanyState::read(\is_string($json) ? $json : null);
    }

    /** For a change that moves no silver, cargo or item: an officer found, a passage counted. */
    public function keepCompany(int $captainId, CompanyState $company): void
    {
        $this->db->update('captain', ['company' => self::company($company)], ['id' => $captainId]);
    }

    /** Null until the first officer is found. */
    private static function company(CompanyState $company): ?string
    {
        return 0 === $company->rev ? null : json_encode($company, \JSON_THROW_ON_ERROR);
    }

    /** @param array<string, mixed> $response */
    public function insertReceipt(int $captainId, CommandKey $key, string $command, array $response, int $revisionAfter, \DateTimeImmutable $now): int
    {
        $this->db->executeStatement(
            'INSERT INTO action_receipt (captain_id, command_id, command, request_hash, response, revision_after, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
            [$captainId, $key->commandId, $command, $key->requestHash, json_encode($response, \JSON_THROW_ON_ERROR | \JSON_UNESCAPED_SLASHES), $revisionAfter, $now->format(self::DATETIME)],
        );

        return (int) $this->db->lastInsertId();
    }

    /**
     * @param array<string, mixed> $r
     *
     * @return array{id: int, name: string, homePort: string|null, revision: int, purseMinor: int, activeHull: string, createdAt: \DateTimeImmutable, refits: int, actorId: int|null}
     */
    private static function listed(array $r): array
    {
        return [
            'id' => (int) $r['id'],
            'name' => (string) $r['captain_name'],
            'homePort' => null === $r['home_port'] ? null : (string) $r['home_port'],
            'revision' => (int) $r['revision'],
            'purseMinor' => (int) $r['purse_minor'],
            'activeHull' => (string) $r['active_hull'],
            'createdAt' => new \DateTimeImmutable((string) $r['created_at'], new \DateTimeZone('UTC')),
            'refits' => (int) $r['refits'],
            'actorId' => null === $r['actor_id'] ? null : (int) $r['actor_id'],
        ];
    }

    /** @return array<string, string|bool> */
    private static function decodeLook(string $json): array
    {
        $look = json_decode($json, true, 8, \JSON_THROW_ON_ERROR);

        return \is_array($look) ? array_filter($look, static fn (mixed $v): bool => \is_string($v) || \is_bool($v)) : [];
    }

    /**
     * @param array<string, mixed> $r
     *
     * @return CaptainRow
     */
    private static function captainRow(array $r): array
    {
        $calling = CallingRecord::read(null === $r['calling'] ? null : (string) $r['calling']);

        return [
            'id' => (int) $r['id'],
            'user_id' => (int) $r['user_id'],
            'name' => null === $r['name'] ? null : (string) $r['name'],
            'home_port' => null === $r['home_port'] ? null : (string) $r['home_port'],
            'purse_minor' => (int) $r['purse_minor'],
            'active_hull' => (string) $r['active_hull'],
            'look' => self::decodeLook((string) $r['look']),
            'guide_enabled' => (bool) $r['guide_enabled'],
            'guide_oil_units' => (int) $r['guide_oil_units'],
            'guide_stored_oil_units' => (int) $r['guide_stored_oil_units'],
            'guide_profit_minor' => (int) $r['guide_profit_minor'],
            'company' => CompanyState::read(null === $r['company'] ? null : (string) $r['company'], $calling->traits),
            'calling' => $calling,
            'revision' => (int) $r['revision'],
            'created_at' => new \DateTimeImmutable((string) $r['created_at'], new \DateTimeZone('UTC')),
        ];
    }

    /**
     * @param CaptainRow                 $c
     * @param array<mixed, mixed>        $items
     * @param list<array<string, mixed>> $cargo
     */
    private static function state(array $c, string $name, array $items, array $cargo): CaptainState
    {
        $stores = ['hold' => [], 'entrepot' => []];
        foreach ($cargo as $row) {
            $stores[(string) $row['store']][(string) $row['commodity_id']] = (int) $row['units'];
        }
        $owned = [];
        foreach ($items as $itemId => $price) {
            $owned[(string) $itemId] = (int) $price;
        }

        return new CaptainState(
            id: $c['id'],
            userId: $c['user_id'],
            name: $name,
            createdAt: $c['created_at'],
            revision: $c['revision'],
            purseMinor: $c['purse_minor'],
            activeHull: $c['active_hull'],
            look: $c['look'],
            guideEnabled: $c['guide_enabled'],
            guideOilUnits: $c['guide_oil_units'],
            guideStoredOilUnits: $c['guide_stored_oil_units'],
            guideProfitMinor: $c['guide_profit_minor'],
            items: $owned,
            hold: $stores['hold'],
            entrepot: $stores['entrepot'],
            company: $c['company'],
            calling: $c['calling'],
        );
    }
}
