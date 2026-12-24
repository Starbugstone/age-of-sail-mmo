<?php

declare(strict_types=1);

namespace App\Log;

use App\Calling\TaskState;

/**
 * What a captain's log knows while deeds are applied to it. LogStore reads and writes it.
 *
 * @phpstan-type Entry array{kind:string,id:string,at:int,near:?string}
 */
final class LogState
{
    /**
     * @param array<string,int>            $counters
     * @param array<string,Entry>          $entries  by "kind:id"
     * @param list<array{ship:int,at:int}> $hailed   the crews hailed lately
     * @param TaskState                    $work     the commission in hand (docs/commissions.md)
     */
    public function __construct(public int $version = 0, public array $counters = [], public array $entries = [], public array $hailed = [], public int $receiptCursor = 0, public TaskState $work = new TaskState())
    {
    }

    public function has(string $kind, string $id): bool
    {
        return isset($this->entries[$kind.':'.$id]);
    }
}
