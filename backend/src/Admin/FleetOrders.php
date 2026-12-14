<?php

declare(strict_types=1);

namespace App\Admin;

use App\Audit\AuditLog;
use App\Audit\AuditType;
use App\Entity\User;
use App\Movement\MerchantFleet;
use App\Movement\Shipping;
use Doctrine\DBAL\Connection;
use Psr\Clock\ClockInterface;

/**
 * @phpstan-import-type Vessel from MerchantFleet
 */
final class FleetOrders
{
    public const CUSTOM_MIN = 1000000;
    public const CUSTOM_MAX = 2000000000;

    public function __construct(private readonly Shipping $shipping, private readonly MerchantFleet $fleet, private readonly Connection $db, private readonly AuditLog $audit, private readonly ClockInterface $clock)
    {
    }

    /** @return Vessel|null */
    public function find(int $id): ?array
    {
        if ($id < 1 || $id > self::CUSTOM_MAX) {
            return null;
        }
        $ship = $this->fleet->current($id);
        if (false !== $ship) {
            return $ship;
        }
        $route = intdiv($id - 1, 128);
        $slot = ($id - 1) % 128;
        $lane = $this->shipping->catalogue()[$route] ?? null;

        return null !== $lane && $slot < $lane['count'] ? $this->fleet->generated($route, $slot, $lane) : null;
    }

    /** @return list<Vessel> */
    public function search(string $query): array
    {
        if ('' === $query || mb_strlen($query) > 48) {
            return [];
        }
        if (preg_match('/^#?([1-9][0-9]{0,9})$/D', $query, $number)) {
            $ship = $this->find((int) $number[1]);

            return $ship ? [$ship] : [];
        }
        $found = $this->fleet->named($query);
        if (preg_match('/ ([1-9][0-9]{0,5})$/D', $query, $match)) {
            $ship = $this->find((int) $match[1]);
            if (null !== $ship && 0 === $ship['revision'] && mb_strtolower($ship['name']) === mb_strtolower($query)) {
                $found[] = $ship;
            }
        }

        return $found;
    }

    /** @return list<array<string,mixed>> */
    public function roster(int $route, int $now): array
    {
        $lane = $this->shipping->catalogue()[$route] ?? throw new \DomainException('Choose a charted route.');
        $rows = [];
        foreach ($this->fleet->schedule([$route => $lane]) as $ship) {
            $rows[] = [...$ship, ...$this->shipping->position($lane, $ship, $now)];
        }
        usort($rows, static fn (array $a, array $b) => [$b['revision'], $a['id']] <=> [$a['revision'], $b['id']]);

        return $rows;
    }

    /** Each create form gets its own number. Replaying a form can never add a second vessel.
     * @return int route to display after the change
     */
    public function change(User $admin, int $id, int $revision, string $action, string $name, string $hull, int $route, bool $trades): int
    {
        $name = trim($name);
        if (!in_array($action, ['create', 'edit', 'delete'], true) || $id < 1 || $id > self::CUSTOM_MAX) {
            throw new \DomainException('Invalid order.');
        }
        if ('delete' !== $action && (!preg_match("/^[\p{L}\p{N}][\p{L}\p{M}\p{N} .’'()-]{0,47}$/uD", $name) || !in_array($hull, $this->fleet->hulls(), true))) {
            throw new \DomainException('Choose a ship type and a name of 1–48 letters, numbers or simple punctuation.');
        }

        return $this->db->transactional(function () use ($admin, $id, $revision, $action, $name, $hull, $route, $trades) {
            // One lock for rare roster changes, never taken by sync or player trades.
            $this->db->executeStatement("INSERT INTO game_setting (name,value,updated_at) VALUES ('fleet_revision','0',UTC_TIMESTAMP()) ON DUPLICATE KEY UPDATE value=value+1,updated_at=UTC_TIMESTAMP()");
            $old = $this->find($id);
            if ('create' === $action ? ($id < self::CUSTOM_MIN || false !== $this->fleet->current($id) || 0 !== $revision) : (null === $old || $old['revision'] !== $revision)) {
                throw new \DomainException('This ship changed or was removed. Reload the roster.');
            }
            $remove = 'delete' === $action;
            $target = $remove ? $old['route'] : $route;
            $lane = $this->shipping->catalogue()[$target] ?? throw new \DomainException('Choose a charted route.');
            $now = (int) $this->clock->now()->format('Uv');
            $moved = ($old['route'] ?? null) !== $target;
            if ($moved && count($this->roster($target, $now)) >= 192) {
                throw new \DomainException('This route is full. Choose another route.');
            }
            if ($revision > 0) {
                $this->db->update('merchant_assignment', ['until_ms' => $now], ['npc_id' => $id, 'revision' => $revision]);
            }
            $cycle = $lane['trip'] * 2;
            $this->db->insert('merchant_assignment', [
                'npc_id' => $id, 'revision' => $revision + 1, 'original_route' => 0 === $revision ? ($old['route'] ?? null) : null,
                'route_id' => $remove ? null : $target, 'name' => $remove ? $old['name'] : $name,
                'hull_id' => $remove ? $old['hullId'] : $hull, 'trades' => (int) (!$remove && $trades),
                'phase_ms' => null === $old || $moved ? $cycle - (($now + 25000) % $cycle) : $old['phase'],
                'since_ms' => $now,
            ]);
            $this->audit->recordNow(AuditType::ADMIN_FLEET, $admin, null, ['action' => $action, 'ship' => $id, 'revision' => $revision + 1, 'oldRoute' => $old['route'] ?? null, 'newRoute' => $remove ? null : $target, 'name' => $remove ? $old['name'] : $name]);

            return $target;
        });
    }
}
