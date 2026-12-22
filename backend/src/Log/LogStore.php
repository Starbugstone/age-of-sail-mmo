<?php

declare(strict_types=1);

namespace App\Log;

use App\Movement\Json;
use Doctrine\DBAL\Connection;

/**
 * DBAL access to captain_log and captain_log_entry. The captain_log row is the only lock a log
 * takes and always the last one of its transaction (docs/captains-log.md#locks).
 *
 * @phpstan-import-type Entry from LogState
 */
final class LogStore
{
    public function __construct(private readonly Connection $db)
    {
    }

    /** One statement of its own: its foreign key check must not wait for a captain while a log is locked. */
    public function open(int $captainId): void
    {
        if (false === $this->db->fetchOne('SELECT 1 FROM captain_log WHERE captain_id = ?', [$captainId])) {
            $this->db->executeStatement("INSERT INTO captain_log (captain_id, receipt_cursor, counters, hailed, updated_at_ms) VALUES (?, 0, '{}', '[]', 0) ON DUPLICATE KEY UPDATE captain_id = captain_id", [$captainId]);
        }
    }

    /**
     * @template T
     *
     * @param callable(): T $fn
     *
     * @return T
     */
    public function transactional(callable $fn): mixed
    {
        return $this->db->transactional(static fn (): mixed => $fn());
    }

    /** Null before the captain's log was first opened. */
    public function lock(int $captainId): ?LogState
    {
        $row = $this->db->fetchAssociative('SELECT id, receipt_cursor, counters, hailed FROM captain_log WHERE captain_id = ? FOR UPDATE', [$captainId]);
        if (false === $row) {
            return null;
        }
        $entries = [];
        foreach ($this->db->fetchAllAssociative('SELECT kind, entry_id, at_ms, near_port FROM captain_log_entry WHERE log_id = ? ORDER BY at_ms, kind, entry_id', [$row['id']]) as $e) {
            $entries[$e['kind'].':'.$e['entry_id']] = ['kind' => (string) $e['kind'], 'id' => (string) $e['entry_id'], 'at' => (int) $e['at_ms'], 'near' => null === $e['near_port'] ? null : (string) $e['near_port']];
        }

        return new LogState(
            (int) $row['id'],
            array_map(Json::int(...), Json::decode((string) $row['counters'])),
            $entries,
            array_map(static fn (mixed $h): array => ['ship' => Json::int(Json::arr($h)['ship']), 'at' => Json::int(Json::arr($h)['at'])], array_values(Json::decode((string) $row['hailed']))),
            (int) $row['receipt_cursor'],
        );
    }

    /**
     * Receipts after the cursor, oldest first. A captain's receipts are inserted under that
     * captain's row lock, so a later one is never visible before an earlier one.
     *
     * @return list<array{id:int,command:string,response:array<string,mixed>,at:int}>
     */
    public function receipts(int $captainId, int $after, int $limit): array
    {
        return array_map(static function (array $r): array {
            $response = Json::decode((string) $r['response']);

            return [
                'id' => (int) $r['id'], 'command' => (string) $r['command'], 'response' => $response,
                'at' => \is_int($response['appliedAtMs'] ?? null) ? $response['appliedAtMs'] : 1000 * (int) strtotime($r['created_at'].' UTC'),
            ];
        }, $this->db->fetchAllAssociative('SELECT id, command, response, created_at FROM action_receipt WHERE captain_id = ? AND id > ? ORDER BY id LIMIT '.$limit, [$captainId, $after]));
    }

    /**
     * @param list<Entry> $fresh
     */
    public function save(LogState $log, array $fresh, int $now): void
    {
        $this->db->update('captain_log', [
            'receipt_cursor' => $log->receiptCursor,
            'counters' => json_encode((object) $log->counters, \JSON_THROW_ON_ERROR),
            'hailed' => json_encode($log->hailed, \JSON_THROW_ON_ERROR),
            'updated_at_ms' => $now,
        ], ['id' => $log->id]);
        foreach (array_chunk($fresh, 100) as $rows) {
            $this->db->executeStatement(
                'INSERT INTO captain_log_entry (log_id, kind, entry_id, at_ms, near_port) VALUES '.implode(', ', array_fill(0, \count($rows), '(?, ?, ?, ?, ?)')),
                array_merge(...array_map(static fn (array $e): array => [$log->id, $e['kind'], $e['id'], $e['at'], $e['near']], $rows)),
            );
        }
    }
}
