<?php

declare(strict_types=1);

namespace App\Movement;

use Doctrine\DBAL\ArrayParameterType;
use Doctrine\DBAL\Connection;

/**
 * @phpstan-import-type Lane from Shipping
 *
 * @phpstan-type Vessel array{id:int,route:int,slot:int,phase:int,trades:bool,revision:int,name:string,hullId:string,fromMs:int,toMs:int}
 */
final class MerchantFleet
{
    /** @var list<array{name:string,hullId:string}> */
    private array $names;

    public function __construct(string $sharedDataDir, private readonly Connection $db)
    {
        /** @var list<array{name:string,hullId:string}> $names */
        $names = json_decode((string) file_get_contents($sharedDataDir.'/world/mediterranean/merchants.json'), true, 16, \JSON_THROW_ON_ERROR);
        $this->names = $names;
    }

    /** @return list<string> */
    public function hulls(): array
    {
        return array_values(array_unique(array_column($this->names, 'hullId')));
    }

    /** @param Lane $lane
     * @return Vessel
     */
    public function generated(int $route, int $slot, array $lane): array
    {
        $id = $route * 128 + $slot + 1;
        $type = $this->names[($route + $slot) % count($this->names)];

        return ['id' => $id, 'route' => $route, 'slot' => $slot, 'phase' => intdiv(2 * $lane['trip'] * $slot, $lane['count']) + $route * 7919, 'trades' => 0 === $slot % 4, 'revision' => 0, 'name' => $type['name'].' '.$id, 'hullId' => $type['hullId'], 'fromMs' => 0, 'toMs' => PHP_INT_MAX];
    }

    /** @param array<string,mixed> $row
     * @return Vessel
     */
    private function assigned(array $row): array
    {
        return ['id' => (int) $row['npc_id'], 'route' => (int) $row['route_id'], 'slot' => 0, 'phase' => (int) $row['phase_ms'], 'trades' => (bool) $row['trades'], 'revision' => (int) $row['revision'], 'name' => (string) $row['name'], 'hullId' => (string) $row['hull_id'], 'fromMs' => (int) $row['since_ms'], 'toMs' => (int) ($row['until_ms'] ?? PHP_INT_MAX)];
    }

    /** @return list<Vessel> */
    public function named(string $name): array
    {
        $rows = $this->db->fetchAllAssociative('SELECT * FROM merchant_assignment WHERE name=? AND until_ms IS NULL AND route_id IS NOT NULL ORDER BY npc_id LIMIT 20', [$name]);

        return array_map($this->assigned(...), $rows);
    }

    /** A null route is a deletion. A missing row still belongs to the built-in schedule.
     * @return Vessel|false|null
     */
    public function current(int $id): array|false|null
    {
        $row = $this->db->fetchAssociative('SELECT * FROM merchant_assignment WHERE npc_id=? ORDER BY revision DESC LIMIT 1', [$id]);

        return false === $row ? false : (null === $row['route_id'] ? null : $this->assigned($row));
    }

    /** Select only the requested lanes. For trade, also include assignments ending during this bell.
     * @param array<int,Lane> $lanes
     *
     * @return \Generator<int,Vessel>
     */
    public function schedule(array $lanes, ?int $since = null): \Generator
    {
        if (!$lanes) {
            return;
        }
        $ids = array_keys($lanes);
        $retired = [];
        $assigned = [];
        $rows = $this->db->fetchAllAssociative(
            'SELECT 1 AS retire_slot, m.* FROM merchant_assignment m WHERE original_route IN (?)
             UNION ALL SELECT 0 AS retire_slot, m.* FROM merchant_assignment m WHERE route_id IN (?) AND (until_ms IS NULL OR until_ms > ?)',
            [$ids, $ids, $since ?? PHP_INT_MAX], [ArrayParameterType::INTEGER, ArrayParameterType::INTEGER, \Doctrine\DBAL\ParameterType::INTEGER]
        );
        foreach ($rows as $row) {
            if ($row['retire_slot']) {
                $retired[(int) $row['npc_id']] = (int) $row['since_ms'];
            } else {
                $assigned[] = $this->assigned($row);
            }
        }
        foreach ($lanes as $route => $lane) {
            for ($slot = 0; $slot < $lane['count']; $slot += null === $since ? 1 : 4) {
                $end = $retired[$route * 128 + $slot + 1] ?? null;
                if (null !== $end && (null === $since || $end <= $since)) {
                    continue;
                }
                $ship = $this->generated($route, $slot, $lane);
                if (null !== $end) {
                    $ship['toMs'] = $end;
                }
                yield $ship;
            }
        }
        foreach ($assigned as $ship) {
            yield $ship;
        }
    }
}
