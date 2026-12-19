<?php

declare(strict_types=1);

namespace App\Movement;

use Doctrine\DBAL\ArrayParameterType;
use Doctrine\DBAL\Connection;

/**
 * Group neighbouring route numbers to keep the live roster read small. Market
 * history reads only the nine-byte clocks of trading ships, never the roster.
 *
 * A state holds progress, speed percent, UTC departure and assignment revision.
 *
 * @phpstan-type State array{int,int,int,int}
 * @phpstan-type Frame array{int,array<int,State>}
 */
final class FleetArchive
{
    public const BLOCK = 16;

    /** @var array<int,Frame> */
    private array $loaded = [];
    private ?int $loadedAt = null;

    public function __construct(private readonly Connection $db)
    {
    }

    /** @param list<int> $routes */
    public function load(array $routes, int $at): void
    {
        if ($this->loadedAt !== $at) {
            $this->loaded = [];
            $this->loadedAt = $at;
        }
        $missing = [];
        foreach ($routes as $route) {
            $block = intdiv($route, self::BLOCK);
            if (!isset($this->loaded[$block])) {
                $missing[$block] = $block;
                $this->loaded[$block] = [0, []];
            }
        }
        if (!$missing) {
            return;
        }
        $sql = 'SELECT block_id,effective_ms,fleet FROM npc_passage
          WHERE block_id IN (?) AND LENGTH(fleet)>0 AND effective_ms=(SELECT MAX(effective_ms) FROM npc_passage WHERE effective_ms<=?)';
        foreach ($this->db->iterateAssociative($sql, [array_values($missing), $at], [ArrayParameterType::INTEGER]) as $row) {
            $this->loaded[(int) $row['block_id']] = [(int) $row['effective_ms'], json_decode((string) gzuncompress($row['fleet']), true, 8, JSON_THROW_ON_ERROR)];
        }
    }

    /** @return Frame */
    public function frame(int $route): array
    {
        return $this->loaded[intdiv($route, self::BLOCK)] ?? [0, []];
    }

    /** @param list<int> $routes
     * @return array<string,PassageClock> keyed by ship and assignment
     */
    public function history(array $routes, int $from, int $to): array
    {
        $blocks = array_unique(array_map(static fn (int $r) => intdiv($r, self::BLOCK), $routes));
        if (!$blocks) {
            return [];
        }
        $sql = 'SELECT block_id, effective_ms, carriers, clocks FROM npc_passage WHERE block_id IN (?)
          AND effective_ms BETWEEN COALESCE((SELECT MAX(effective_ms) FROM npc_passage WHERE effective_ms<=?),?) AND ?
          ORDER BY block_id,effective_ms';
        $groups = [];
        foreach ($this->db->iterateAssociative($sql, [array_values($blocks), $from, $from, $to], [ArrayParameterType::INTEGER]) as $row) {
            $key = (int) $row['block_id'];
            $groups[$key][] = [(int) $row['effective_ms'], $row['carriers'], $row['clocks']];
        }
        $result = [];
        foreach ($groups as $rows) {
            $times = $frames = $offsets = $indices = [];
            $previous = null;
            foreach ($rows as [$time, $carriers, $packed]) {
                if ($carriers !== $previous) {
                    $previous = $carriers;
                    $offsets = array_flip(json_decode((string) gzuncompress($carriers), true, 4, JSON_THROW_ON_ERROR));
                }
                $times[] = $time;
                $frames[] = (string) gzuncompress($packed);
                $indices[] = $offsets;
            }
            // When a reassignment moves a column, isolate its block. Other
            // clocks share the packed frame strings without per-ship copies.
            $result += self::columns($times, $frames, $indices);
        }

        return $result;
    }

    /** @param list<int> $times
     * @param list<string>            $frames
     * @param list<array<string,int>> $indices
     *
     * @return array<string,PassageClock>
     */
    private static function columns(array $times, array $frames, array $indices): array
    {
        $all = [];
        $changed = false;
        foreach ($indices as $index) {
            if ($indices[0] !== $index) {
                $changed = true;
            }
            if ($all !== $index) {
                $all += $index;
            }
        }
        $out = [];
        foreach ($all as $key => $offset) {
            if (!$changed) {
                $out[$key] = new PassageClock($times, $frames, 9 * $offset);
                continue;
            }
            $at = $data = [];
            foreach ($indices as $i => $index) {
                if (isset($index[$key])) {
                    $at[] = $times[$i];
                    $data[] = substr($frames[$i], 9 * $index[$key], 9);
                }
            }
            $out[$key] = new PassageClock($at, $data);
        }

        return $out;
    }

    /** Keep five live snapshots. Older calls only need the compact trading clocks.
     * Retain those for the fourteen-day stock journal plus the three-day freight
     * window and one preceding anchor, even across a long publication gap.
     */
    public function compact(int $at): void
    {
        $old = $this->db->fetchOne('SELECT DISTINCT effective_ms FROM npc_passage ORDER BY effective_ms DESC LIMIT 1 OFFSET 5');
        if (false !== $old) {
            $this->db->executeStatement("UPDATE npc_passage SET fleet='' WHERE effective_ms=?", [$old]);
        }
        $this->db->executeStatement('DELETE FROM npc_passage WHERE effective_ms < (SELECT retained FROM
            (SELECT MAX(effective_ms) AS retained FROM npc_passage WHERE effective_ms < ?) t) LIMIT 5000', [$at - 17 * 86400000]);
    }

    /** @param array<int,State> $ships
     * @param list<string> $carriers
     */
    public function save(int $block, int $at, array $ships, array $carriers, string $clocks): void
    {
        $this->db->insert('npc_passage', [
            'block_id' => $block, 'effective_ms' => $at,
            'fleet' => gzcompress(json_encode($ships, JSON_THROW_ON_ERROR), 1),
            'carriers' => gzcompress(json_encode($carriers, JSON_THROW_ON_ERROR), 1),
            'clocks' => gzcompress($clocks, 1),
        ]);
        $this->loadedAt = null;
    }
}
