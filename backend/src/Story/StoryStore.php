<?php

declare(strict_types=1);

namespace App\Story;

use App\Movement\Json;
use Doctrine\DBAL\Connection;
use Symfony\Contracts\Service\ResetInterface;

/**
 * DBAL access to captain_story, and what this request changed in it for its answer (LogAnswer).
 * The row is locked after cargo and stock and before captain_log (docs/stories.md#storage-and-locks).
 *
 * @phpstan-import-type Offer from StoryState
 * @phpstan-import-type Thread from StoryState
 * @phpstan-import-type Done from StoryState
 *
 * @phpstan-type Page array{version:int,base?:int,open?:Offer|null,threads?:list<Thread>,seaAt?:int,quayAt?:int,dress?:string,done?:list<Done>,finds?:object,others?:list<array{int,int}>}
 * @phpstan-type Row array{version:int,seed:int,dress:string,state:StoryState}
 */
final class StoryStore implements ResetInterface
{
    /** @var Page|null */
    private ?array $news = null;

    public function __construct(private readonly Connection $db)
    {
    }

    /** Locks the captain before the new row, the order every command takes them in. */
    public function open(int $captainId): void
    {
        $this->db->executeStatement("INSERT INTO captain_story (captain_id, version, seed, progress, done, finds, dress) SELECT id, 0, ?, '{}', '[]', '{}', '' FROM captain WHERE id = ? ON DUPLICATE KEY UPDATE captain_id = captain_story.captain_id", [random_int(1, 0x7FFFFFFF), $captainId]);
    }

    /** @return Row|null null before the captain's log was first opened */
    public function find(int $captainId, bool $lock = false): ?array
    {
        $row = $this->db->fetchAssociative('SELECT version, seed, progress, done, finds, dress FROM captain_story WHERE captain_id = ?'.($lock ? ' FOR UPDATE' : ''), [$captainId]);
        if (false === $row) {
            return null;
        }
        /** @var array{count?:int,open?:Offer|null,threads?:list<Thread>,seaAt?:int,quayAt?:int} $progress */
        $progress = Json::decode((string) $row['progress']);
        /** @var list<Done> $done */
        $done = Json::decode((string) $row['done']);

        return [
            'version' => (int) $row['version'], 'seed' => (int) $row['seed'], 'dress' => (string) $row['dress'],
            'state' => new StoryState($progress['count'] ?? 0, $progress['open'] ?? null, $progress['threads'] ?? [], $done,
                array_map(static fn (mixed $n): int => Json::int($n), Json::decode((string) $row['finds'])), $progress['seaAt'] ?? 0, $progress['quayAt'] ?? 0),
        ];
    }

    /**
     * The stories of the other captains of this captain's account. An order reads them under the lock on the fleet standing.
     *
     * @return list<StoryState>
     */
    public function others(int $captainId): array
    {
        $states = [];
        foreach ($this->db->fetchFirstColumn('SELECT s.done FROM captain_story s JOIN captain c ON c.id = s.captain_id WHERE c.user_id = (SELECT user_id FROM captain WHERE id = ?) AND c.id <> ?', [$captainId, $captainId]) as $json) {
            /** @var list<Done> $done */
            $done = Json::decode((string) $json);
            $states[] = new StoryState(done: $done);
        }

        return $states;
    }

    /**
     * One write, of the columns that changed. The answer of this request carries the change.
     *
     * @param Row $row   as it is now
     * @param int $done  choices in it that are new
     * @param int $finds finds in it that are new
     */
    public function save(int $captainId, array $row, int $done = 0, int $finds = 0): void
    {
        $s = $row['state'];
        $progress = ['count' => $s->count, 'open' => $s->open, 'threads' => $s->threads, 'seaAt' => $s->seaAt, 'quayAt' => $s->quayAt];
        $this->db->update('captain_story', [
            'version' => $row['version'] + 1, 'dress' => $row['dress'],
            'progress' => json_encode($progress, \JSON_THROW_ON_ERROR),
        ] + (0 < $done ? ['done' => json_encode($s->done, \JSON_THROW_ON_ERROR)] : [])
          + (0 < $finds ? ['finds' => json_encode((object) $s->finds, \JSON_THROW_ON_ERROR)] : []), ['captain_id' => $captainId]);
        // A second change in one request builds on the first one's page.
        $this->news = [
            ...self::page([...$row, 'version' => $row['version'] + 1]), 'base' => $this->news['base'] ?? $row['version'],
            'done' => [...$this->news['done'] ?? [], ...\array_slice($s->done, \count($s->done) - $done)],
            'finds' => (object) [...(array) ($this->news['finds'] ?? []), ...\array_slice($s->finds, \count($s->finds) - $finds, null, true)],
        ];
    }

    /**
     * The whole of a captain's stories for the answer, or only the version when the page has it.
     *
     * @param Row $row
     */
    public function tell(array $row, ?int $version = null): void
    {
        $this->news = $version === $row['version'] ? ['version' => $version] : self::page($row);
    }

    /**
     * @param Row $row
     *
     * @return Page
     */
    private static function page(array $row): array
    {
        $s = $row['state'];

        return ['version' => $row['version'], 'open' => $s->open, 'threads' => $s->threads, 'seaAt' => $s->seaAt, 'quayAt' => $s->quayAt, 'dress' => $row['dress'], 'done' => $s->done, 'finds' => (object) $s->finds];
    }

    /**
     * How the stories of the fleet's other captains weigh on its standing, so that a page can say what a choice still moves.
     *
     * @param list<array{int,int}> $moves UTC ms and points
     */
    public function tellOthers(array $moves): void
    {
        if (null !== $this->news && [] !== $moves) {
            $this->news['others'] = $moves;
        }
    }

    /** @return Page|null */
    public function news(): ?array
    {
        return $this->news;
    }

    public function reset(): void
    {
        $this->news = null;
    }
}
