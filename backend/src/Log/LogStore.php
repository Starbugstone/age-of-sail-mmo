<?php

declare(strict_types=1);

namespace App\Log;

use App\Calling\CallingRecord;
use App\Calling\TaskState;
use App\Movement\Json;
use Doctrine\DBAL\Connection;

/**
 * DBAL access to captain_log. Its row is the only lock a log takes, and the last one of its transaction.
 * Only two lock more after it: a sale to a town in crisis (the fleet's part, then the captain's
 * stories) and a friendly hail (the market book), see backend/README.md#lock-order.
 *
 * @phpstan-import-type Entry from LogState
 */
final class LogStore
{
    private const COLUMNS = 'SELECT version, receipt_cursor, counters, hailed, entries, work FROM captain_log WHERE captain_id = ?';

    public function __construct(private readonly Connection $db)
    {
    }

    /** Locks the captain before the new log, the order every trade takes them in. */
    public function open(int $captainId): void
    {
        $this->db->executeStatement("INSERT INTO captain_log (captain_id, version, receipt_cursor, counters, hailed, entries) SELECT id, 0, 0, '{}', '[]', '[]' FROM captain WHERE id = ? ON DUPLICATE KEY UPDATE captain_id = captain_log.captain_id", [$captainId]);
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
    public function find(int $captainId, bool $lock = false): ?LogState
    {
        $row = $this->db->fetchAssociative(self::COLUMNS.($lock ? ' FOR UPDATE' : ''), [$captainId]);
        if (false === $row) {
            return null;
        }
        $entries = [];
        foreach (Json::decode((string) $row['entries']) as $entry) {
            [$kind, $id, $at, $near] = array_values(Json::arr($entry));
            $entries[Json::str($kind).':'.Json::str($id)] = ['kind' => Json::str($kind), 'id' => Json::str($id), 'at' => Json::int($at), 'near' => null === $near ? null : Json::str($near)];
        }

        return new LogState(
            (int) $row['version'],
            array_map(static fn (mixed $n): int => Json::int($n), Json::decode((string) $row['counters'])),
            $entries,
            array_map(static fn (mixed $h): array => ['ship' => Json::int(Json::arr($h)['ship']), 'at' => Json::int(Json::arr($h)['at'])], array_values(Json::decode((string) $row['hailed']))),
            (int) $row['receipt_cursor'],
            self::task($row['work']),
        );
    }

    /** @return array{record:CallingRecord,task:TaskState} a captain's callings and the commission in hand, in one read */
    public function callingOf(int $captainId): array
    {
        $row = $this->db->fetchAssociative('SELECT c.calling, l.work FROM captain c LEFT JOIN captain_log l ON l.captain_id = c.id WHERE c.id = ?', [$captainId]) ?: ['calling' => null, 'work' => null];

        return ['record' => CallingRecord::read(null === $row['calling'] ? null : (string) $row['calling']), 'task' => self::task($row['work'])];
    }

    /** The commission in hand, with the log's row locked. The caller holds the captain's lock, so a first log can be opened. */
    public function lockTask(int $captainId): TaskState
    {
        $work = $this->db->fetchOne('SELECT work FROM captain_log WHERE captain_id = ? FOR UPDATE', [$captainId]);
        if (false === $work) {
            $this->open($captainId);
        }

        return self::task($work ?: null);
    }

    public function saveTask(int $captainId, TaskState $task): void
    {
        $this->db->update('captain_log', ['work' => json_encode($task, \JSON_THROW_ON_ERROR)], ['captain_id' => $captainId]);
    }

    private static function task(mixed $work): TaskState
    {
        return TaskState::read(\is_string($work) ? $work : null);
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

    /** One write, of the columns that changed: most deeds only move a counter. */
    public function save(int $captainId, LogState $log, bool $newEntries): void
    {
        $this->db->update('captain_log', [
            'version' => $log->version,
            'receipt_cursor' => $log->receiptCursor,
            'counters' => json_encode((object) $log->counters, \JSON_THROW_ON_ERROR),
            'hailed' => json_encode($log->hailed, \JSON_THROW_ON_ERROR),
        ] + ($newEntries ? ['entries' => json_encode(self::rows($log->entries), \JSON_THROW_ON_ERROR)] : []), ['captain_id' => $captainId]);
    }

    /**
     * Entries as the table and the API write them: kind, id, UTC ms and nearest port.
     *
     * @param array<array-key,Entry> $entries
     *
     * @return list<array{string,string,int,?string}>
     */
    public static function rows(array $entries): array
    {
        return array_map(static fn (array $e): array => [$e['kind'], $e['id'], $e['at'], $e['near']], array_values($entries));
    }
}
