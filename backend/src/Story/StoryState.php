<?php

declare(strict_types=1);

namespace App\Story;

/**
 * One captain's stories: what is on offer, what was promised, what was decided and what was found
 * (docs/stories.md#storage-and-locks). Everything else a story leaves behind is read from these.
 *
 * @phpstan-type Offer array{id:string,at:'sea'|'quay',port:string,x:int,z:int,until:int}
 * @phpstan-type Thread array{id:string,port:?string,place:?string,from:int,until:?int,missed:?string}
 * @phpstan-type Done array{string,string,int,int,string}
 */
final class StoryState
{
    /**
     * @param Offer|null        $open
     * @param list<Thread>      $threads
     * @param list<Done>        $done    encounter, choice, index of its end, UTC ms, nearest port
     * @param array<string,int> $finds   place or great port => UTC ms
     */
    public function __construct(
        public int $count = 0,
        public ?array $open = null,
        public array $threads = [],
        public array $done = [],
        public array $finds = [],
        public int $seaAt = 0,
        public int $quayAt = 0,
    ) {
    }

    public function met(string $encounter): bool
    {
        return \in_array($encounter, array_column($this->done, 0), true);
    }
}
