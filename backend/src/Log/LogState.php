<?php

declare(strict_types=1);

namespace App\Log;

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
     */
    public function __construct(public readonly int $id = 0, public array $counters = [], public array $entries = [], public array $hailed = [], public int $receiptCursor = 0)
    {
    }

    public function has(string $kind, string $id): bool
    {
        return isset($this->entries[$kind.':'.$id]);
    }
}
