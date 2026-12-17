<?php

declare(strict_types=1);

namespace App\Movement;

use Doctrine\DBAL\ArrayParameterType;
use Doctrine\DBAL\Connection;

/**
 * @phpstan-import-type Lane from Shipping
 *
 * @phpstan-type Company array{armed:bool,role:string,faction:string,hullId:string}
 * @phpstan-type Register array{prefixes:list<string>,emblems:list<string>,names:list<string>,piratePrefixes:list<string>,pirateEmblems:list<string>,companies:list<Company>}
 * @phpstan-type Vessel array{armed:bool,id:int,route:int,slot:int,phase:int,trades:bool,revision:int,name:string,hullId:string,role:string,faction:string,fromMs:int,toMs:int}
 */
final class MerchantFleet
{
    public const CUSTOM_MIN = 1000000;

    /** @var array<int,true> */
    private array $patrolRoutes;

    /** @var Register */
    private array $register;

    public function __construct(string $sharedDataDir, private readonly Connection $db)
    {
        /** @var Register $register */
        $register = Json::decode((string) file_get_contents($sharedDataDir.'/world/mediterranean/merchants.json'));
        $this->register = $register;
        /** @var list<int> $routes */
        $routes = Json::decode((string) file_get_contents($sharedDataDir.'/world/mediterranean/corsairs.json'));
        $this->patrolRoutes = array_fill_keys($routes, true);
    }

    /** @return list<string> */
    public function hulls(): array
    {
        return array_values(array_unique(array_column($this->register['companies'], 'hullId')));
    }

    /** Company follows the ship number across changes of hull or route. Admin additions are merchants.
     * @return Company
     */
    private function company(int $id): array
    {
        $companies = $this->register['companies'];
        // Stagger the crew rotation each quarter of the lane to vary rigs on parallel passages.
        $slot = ($id - 1) % 128;
        $index = ($id - 1 - 4 * intdiv($slot, 32)) % count($companies);
        $entry = $companies[$index];
        if (!isset($this->patrolRoutes[intdiv($id - 1, 128)]) && 'Pirates' === $entry['faction']) {
            $entry = $companies[$index - 1];
        }

        return ['armed' => $entry['armed'], 'role' => $entry['role'], 'faction' => $entry['faction'], 'hullId' => $entry['hullId']];
    }

    /** Same permutation as atlas/fleet.ts. A port name disambiguates ships from other routes. */
    private function registerName(int $route, int $slot, string $home, string $faction): string
    {
        $book = $this->register;
        if ('Pirates' === $faction) {
            $n = count($book['pirateEmblems']);
            $code = ($route * 21 + intdiv($slot, 4) * 73) % (count($book['piratePrefixes']) * $n);

            return $book['piratePrefixes'][intdiv($code, $n)].' '.$book['pirateEmblems'][$code % $n].' of '.$home;
        }
        $n = count($book['emblems']);
        $pairs = count($book['prefixes']) * $n;
        $code = ($route * 21 + $slot * 73) % ($pairs + count($book['names']));
        $mark = $code < $pairs ? $book['prefixes'][intdiv($code, $n)].' '.$book['emblems'][$code % $n] : $book['names'][$code - $pairs];

        return $mark.' of '.$home;
    }

    /** @param Lane $lane
     * @return Vessel
     */
    public function generated(int $route, int $slot, array $lane): array
    {
        $id = $route * 128 + $slot + 1;

        $company = $this->company($id);
        $pirate = 'Pirates' === $company['faction'];

        if (!$pirate) {
            $company['hullId'] = $lane['hullId'] ?? $company['hullId'];
            $company['role'] = $lane['role'] ?? $company['role'];
        }

        return [
            ...$company, 'id' => $id, 'route' => $route, 'slot' => $slot,
            'phase' => $pirate ? $id * 7919 : intdiv(2 * $lane['trip'] * $slot, $lane['count']) + $route * 7919,
            'trades' => !$pirate && 0 === $slot % 4, 'revision' => 0,
            'name' => $this->registerName($lane['register']['seed'] ?? $route, $slot, $lane['register']['home'] ?? $lane['from'], $company['faction']),
            'fromMs' => 0, 'toMs' => PHP_INT_MAX,
        ];
    }

    /** @param array<string,mixed> $row
     * @return Vessel
     */
    private function assigned(array $row): array
    {
        $id = (int) $row['npc_id'];

        $company = $this->company($id);

        return [...$company, 'id' => $id, 'route' => (int) $row['route_id'], 'slot' => 0, 'phase' => (int) $row['phase_ms'], 'trades' => 'Merchants' === $company['faction'] && (bool) $row['trades'], 'revision' => (int) $row['revision'], 'name' => (string) $row['name'], 'hullId' => (string) $row['hull_id'], 'fromMs' => (int) $row['since_ms'], 'toMs' => (int) ($row['until_ms'] ?? PHP_INT_MAX)];
    }

    /** @return list<Vessel> */
    public function named(string $name): array
    {
        $rows = $this->db->fetchAllAssociative('SELECT * FROM merchant_assignment WHERE name=? AND until_ms IS NULL AND route_id IS NOT NULL ORDER BY npc_id LIMIT 20', [$name]);

        return array_map(fn (array $row): array => $this->assigned($row), $rows);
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
