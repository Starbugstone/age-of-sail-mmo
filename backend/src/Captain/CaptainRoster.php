<?php

declare(strict_types=1);

namespace App\Captain;

use App\Audit\AuditLog;
use App\Audit\AuditType;
use App\Economy\CommandKey;
use App\Economy\FleetBank;
use App\Entity\User;
use App\Market\MarketRules;
use App\Market\MarketService;
use App\Movement\MovementService;
use App\Settings\GameSettings;
use App\Shipyard\Refits;
use App\World\WorldMap;
use Psr\Clock\ClockInterface;

/**
 * An account's captains (docs/captains.md): how many it may have, commissioning another from a
 * home port, switching the one it plays, and where each one's ship is. The account plays its
 * active captain; every captain-scoped request resolves it from the account, never from input.
 */
final class CaptainRoster
{
    /** Settlement rank of the ports a new captain may start from (the region's major ports). */
    public const HOME_PORT_RANK = 1;

    public function __construct(
        private readonly CaptainStore $store,
        private readonly FleetBank $bank,
        private readonly GameSettings $settings,
        private readonly WorldMap $world,
        private readonly CaptainCatalog $catalog,
        private readonly MarketRules $rules,
        private readonly MovementService $movement,
        private readonly AuditLog $audit,
        private readonly ClockInterface $clock,
    ) {
    }

    /** The account's own limit, else the global setting. */
    public function limitFor(User $user): int
    {
        return $user->getCaptainLimit() ?? $this->settings->captainLimit();
    }

    /** What every new captain starts with, paid at the first trade. */
    public function startingPurse(): string
    {
        return $this->catalog->economy()->currency->format($this->rules->grant());
    }

    /** The active captain's id, plain read; null before the first captain. */
    public function active(int $userId): ?int
    {
        return $this->store->activeId($userId);
    }

    /**
     * The active captain's id, commissioning a first one at the chart spawn when the account has
     * none (a player who reached the sea without choosing a home port). One short transaction.
     */
    public function ensureActive(int $userId): int
    {
        return $this->store->connection()->transactional(function () use ($userId): int {
            $this->store->seed($userId, MarketService::LOOK, MarketService::HULL, $this->clock->now()->setTimezone(new \DateTimeZone('UTC')));

            return $this->store->activeId($userId) ?? throw new \LogicException('The account has no captain after seeding one.');
        });
    }

    /**
     * Ports a new captain may start from, by name.
     *
     * @return list<array{id: string, name: string}>
     */
    public function homePorts(): array
    {
        $ports = [];
        foreach ($this->world->region()['settlements'] as $s) {
            if (self::HOME_PORT_RANK === $s['rank']) {
                $ports[] = ['id' => $s['id'], 'name' => $s['name']];
            }
        }
        usort($ports, static fn (array $a, array $b): int => strcmp($a['name'], $b['name']));

        return $ports;
    }

    /**
     * Commissions another captain and makes it the active one. The name is trimmed and checked
     * like a display name; the home port must be one of homePorts().
     *
     * @throws CaptainRefusal
     */
    public function commission(User $user, string $name, string $homePort, string $figure = 'male', ?string $commandId = null, ?int $expectedCost = null): int
    {
        $userId = $user->getId() ?? throw new \LogicException('Only stored accounts have captains.');
        $name = trim((string) preg_replace('/\s+/u', ' ', $name));
        if (mb_strlen($name) < 3 || mb_strlen($name) > 24 || 1 !== preg_match("/^[\\p{L}\\p{N}][\\p{L}\\p{N} '\\-]*[\\p{L}\\p{N}]$/u", $name)) {
            throw new CaptainRefusal('invalid_name', 'Use 3 to 24 letters, numbers, spaces, apostrophes and hyphens. Start and end with a letter or number.');
        }
        if (!\in_array($homePort, array_column($this->homePorts(), 'id'), true)) {
            throw new CaptainRefusal('invalid_home_port', 'Choose one of the listed home ports.');
        }
        if (!\in_array($figure, ['female', 'male'], true)) {
            throw new CaptainRefusal('invalid_figure', 'Choose Female or Male.');
        }
        $look = [...MarketService::LOOK, 'female' => 'female' === $figure];
        $key = CommandKey::of($commandId ?? bin2hex(random_bytes(16)), 'commission', compact('name', 'homePort', 'figure', 'expectedCost'));
        [$id, $created] = $this->store->commission($this->bank, $key, $userId, $name, $homePort, $this->limitFor($user), $look, MarketService::HULL, $expectedCost, $this->clock->now()->setTimezone(new \DateTimeZone('UTC')));
        if ($created) {
            $this->audit->recordNow(AuditType::CAPTAIN_COMMISSIONED, $user, $user, ['captain' => $name, 'homePort' => $homePort]);
        }

        return $id;
    }

    public function assertRetirable(int $userId, int $captainId): void
    {
        if (!$this->store->owns($captainId, $userId) || $this->store->admiral($userId) === $captainId) {
            throw new CaptainRefusal('cannot_retire', 'The admiral cannot be retired.');
        }
    }

    /** Switches the captain the account plays. False for a captain the account does not own. */
    public function activate(User $user, int $captainId): bool
    {
        $userId = $user->getId() ?? throw new \LogicException('Only stored accounts have captains.');
        if ($this->store->activeId($userId) === $captainId) {
            return true;
        }
        if (!$this->store->activate($userId, $captainId)) {
            return false;
        }
        $name = null;
        foreach ($this->store->listForUser($userId) as $c) {
            if ($c['id'] === $captainId) {
                $name = $c['name'];
            }
        }
        $this->audit->recordNow(AuditType::CAPTAIN_SWITCHED, $user, $user, ['captain' => (string) $name]);

        return true;
    }

    /**
     * The captains page: each captain with its ship's position and nearest port, the active one,
     * the limit and whether another may be commissioned. Read-only.
     *
     * @return array{active: int|null, limit: int, count: int, canCommission: bool, captains: list<array<string, mixed>>}
     */
    public function overview(User $user): array
    {
        $userId = $user->getId() ?? throw new \LogicException('Only stored accounts have captains.');
        $captains = $this->store->listForUser($userId);
        $positions = $this->movement->fleet(array_column($captains, 'id'));
        $ports = $this->world->region()['settlements'];
        $active = $this->store->activeId($userId);
        $limit = $this->limitFor($user);

        $out = [];
        foreach ($captains as $c) {
            $out[] = $this->card($captains[0]['id'] === $c['id'], $c, $positions[$c['id']] ?? null, $active, $ports);
        }

        return ['active' => $active, 'limit' => $limit, 'count' => \count($captains), 'canCommission' => \count($captains) < $limit, 'captains' => $out];
    }

    /**
     * The account's captains for the account page: overview() without positions, so the page
     * evaluates no voyage. Two plain reads.
     *
     * @return list<array<string, mixed>>
     */
    public function summaries(User $user): array
    {
        $userId = $user->getId() ?? throw new \LogicException('Only stored accounts have captains.');
        $active = $this->store->activeId($userId);

        $captains = $this->store->listForUser($userId);

        return array_map(fn (array $c): array => array_diff_key($this->card($captains[0]['id'] === $c['id'], $c, null, $active, []), ['position' => true, 'where' => true]), $captains);
    }

    /**
     * One captain of the account as overview() lists it, plus its look, for the captain details
     * dialog. Null for a captain of another account or none: the store reads it with the
     * account's id in the WHERE clause, before the position read. Read-only.
     *
     * @return array<string, mixed>|null
     */
    public function detail(User $user, int $captainId): ?array
    {
        $userId = $user->getId() ?? throw new \LogicException('Only stored accounts have captains.');
        $captain = $this->store->oneForUser($userId, $captainId);
        if (null === $captain) {
            return null;
        }
        $pos = $this->movement->fleet([$captainId])[$captainId] ?? null;
        $ports = null === $pos ? [] : $this->world->region()['settlements'];

        return [...$this->card($this->store->admiral($userId) === $captainId, $captain, $pos, $this->store->activeId($userId), $ports), 'look' => $captain['look']];
    }

    /**
     * @param array{id: int, name: string, homePort: string|null, revision: int, purseMinor: int, activeHull: string, createdAt: \DateTimeImmutable, refits: int}   $c
     * @param array{x: float, z: float, h: float, moving: bool, live: bool, voyage: string|null}|null                                                               $pos
     * @param list<array{id: string, name: string, rank: int, pos: array{x: float, z: float}, harbour: array{x: float, z: float}, quay: array{x: float, z: float}}> $ports
     *
     * @return array<string, mixed>
     */
    private function card(bool $admiral, array $c, ?array $pos, ?int $active, array $ports): array
    {
        $home = null === $c['homePort'] ? null : $this->world->settlement($c['homePort']);
        $near = null === $pos ? null : self::nearest($ports, $pos['x'], $pos['z']);

        return [
            'id' => $c['id'],
            'name' => $c['name'],
            'active' => $c['id'] === $active,
            'admiral' => $admiral,
            'homePort' => $home['name'] ?? null,
            'hull' => $this->catalog->hull($c['activeHull'])['name'] ?? ucfirst(str_replace('-', ' ', $c['activeHull'])),
            'capacityKg' => $this->catalog->cargoCapacityKg($c['activeHull'], Refits::names($c['refits'])),
            'purse' => $this->catalog->economy()->currency->format(0 === $c['revision'] ? $this->rules->grant() : $c['purseMinor']),
            'commissioned' => $c['revision'] > 0,
            'createdAt' => $c['createdAt'],
            'position' => $pos,
            'where' => self::where($pos, $near, $home),
        ];
    }

    /**
     * @param list<array{id: string, name: string, rank: int, pos: array{x: float, z: float}, harbour: array{x: float, z: float}, quay: array{x: float, z: float}}> $ports
     *
     * @return array{name: string, distanceM: float}|null
     */
    private static function nearest(array $ports, float $x, float $z): ?array
    {
        $best = null;
        foreach ($ports as $p) {
            $d = hypot($p['harbour']['x'] - $x, $p['harbour']['z'] - $z);
            if (null === $best || $d < $best['distanceM']) {
                $best = ['name' => $p['name'], 'distanceM' => $d];
            }
        }

        return $best;
    }

    /**
     * A short human description of where the ship is.
     *
     * @param array{x: float, z: float, h: float, moving: bool, live: bool, voyage: string|null}|null $pos
     * @param array{name: string, distanceM: float}|null                                              $near
     * @param array<string, mixed>|null                                                               $home
     */
    private static function where(?array $pos, ?array $near, ?array $home): string
    {
        if (null === $pos || null === $near) {
            return null === $home ? 'Not yet at sea' : \sprintf('Waiting at %s', (string) $home['name']);
        }
        $place = $near['distanceM'] < 1500 ? 'at '.$near['name'] : \sprintf('%s nmi from %s', number_format($near['distanceM'] / 1852, $near['distanceM'] < 18520 ? 1 : 0), $near['name']);

        return match (true) {
            'sailing' === $pos['voyage'] => 'On a voyage, '.$place,
            $pos['moving'] => 'Under way, '.$place,
            default => ucfirst($place),
        };
    }
}
