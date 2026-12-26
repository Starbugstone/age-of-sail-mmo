<?php

declare(strict_types=1);

namespace App\Calling;

/**
 * What a captain has earned with commissions, as the captain row keeps it
 * (docs/commissions.md#storage-and-locks). A pure value: CallingRules makes the next one.
 *
 * @phpstan-type Saved array{rev:int,xp:array<string,int>,traits:list<string>,regard:array<string,int>,taken:array<string,int>,badge:string}
 */
final class CallingRecord implements \JsonSerializable
{
    /**
     * @param array<string,int> $xp     experience by calling
     * @param list<string>      $traits carried now
     * @param array<string,int> $regard 1 for a friend, -1 for a patron crossed
     * @param array<string,int> $taken  papers finished that still hang on their board, by the time they come down
     * @param string            $badge  what other captains see: the calling's number and level
     */
    public function __construct(
        public readonly int $rev = 0,
        public readonly array $xp = [],
        public readonly array $traits = [],
        public readonly array $regard = [],
        public readonly array $taken = [],
        public readonly string $badge = '',
    ) {
    }

    /** @return Saved */
    public function toArray(): array
    {
        return ['rev' => $this->rev, 'xp' => $this->xp, 'traits' => $this->traits, 'regard' => $this->regard, 'taken' => $this->taken, 'badge' => $this->badge];
    }

    /** @return array<string,mixed> what the database and the API both write */
    public function jsonSerialize(): array
    {
        return [...$this->toArray(), 'xp' => (object) $this->xp, 'regard' => (object) $this->regard, 'taken' => (object) $this->taken];
    }

    public static function read(?string $json): self
    {
        if (null === $json) {
            return new self();
        }
        /** @var Saved $saved */
        $saved = json_decode($json, true, 8, \JSON_THROW_ON_ERROR);

        return new self($saved['rev'], $saved['xp'], $saved['traits'], $saved['regard'], $saved['taken'], $saved['badge']);
    }
}
