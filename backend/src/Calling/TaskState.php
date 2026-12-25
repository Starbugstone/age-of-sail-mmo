<?php

declare(strict_types=1);

namespace App\Calling;

/**
 * The commission a captain has in hand, as the log row keeps it (docs/commissions.md#storage-and-locks):
 * whatever the log verifies moves it under the lock it takes anyway.
 *
 * @phpstan-type Offer array{key:string,work:string,span:string,home:string,there:string,near:?string,good:?string,km:int,nearKm:int,until:int}
 * @phpstan-type Task array{key:string,work:string,span:string,home:string,there:string,near:?string,good:?string,km:int,nearKm:int,until:int,leg:int,count:int,crews:list<int>,end:?int}
 */
final class TaskState implements \JsonSerializable
{
    /** @param Task|null $now */
    public function __construct(public readonly int $rev = 0, public readonly ?array $now = null)
    {
    }

    /** @param Task|null $now */
    public function next(?array $now): self
    {
        return new self($this->rev + 1, $now);
    }

    /** @return array{rev:int,now:Task|null} */
    public function jsonSerialize(): array
    {
        return ['rev' => $this->rev, 'now' => $this->now];
    }

    public static function read(?string $json): self
    {
        if (null === $json) {
            return new self();
        }
        /** @var array{rev:int,now:Task|null} $saved */
        $saved = json_decode($json, true, 8, \JSON_THROW_ON_ERROR);

        return new self($saved['rev'], $saved['now']);
    }
}
