<?php

declare(strict_types=1);

namespace App\Company;

/**
 * A captain's officers as the captain row keeps them (docs/ships-company.md#storage-and-locks): who is
 * aboard, who was found, what each has learnt and what is owed. A pure value: Officers makes the next one.
 *
 * @phpstan-type Saved array{rev:int,crew:list<string>,met:list<string>,xp:array<string,int>,forks:array<string,int>,owed:int,unpaid:bool,port:?string,finds:int,paid:int}
 */
final class CompanyState implements \JsonSerializable
{
    /**
     * @param list<string>      $crew   officers aboard, first signed first
     * @param list<string>      $met    officers found
     * @param array<string,int> $xp     what everyone who ever served has learnt
     * @param array<string,int> $forks  the speciality chosen, 0 or 1
     * @param bool              $unpaid the purse did not cover the last payday: nobody works
     * @param ?string           $port   where the last payday was
     * @param int               $finds  log entries counted at the last payday
     * @param int               $paid   silver paid that day, in soldi
     * @param list<string>      $traits the captain's own, kept with their callings (App\Calling\CallingRecord)
     */
    public function __construct(
        public readonly int $rev = 0,
        public readonly array $crew = [],
        public readonly array $met = [],
        public readonly array $xp = [],
        public readonly array $forks = [],
        public readonly int $owed = 0,
        public readonly bool $unpaid = false,
        public readonly ?string $port = null,
        public readonly int $finds = 0,
        public readonly int $paid = 0,
        public readonly array $traits = [],
    ) {
    }

    /** @param array<string,mixed> $changes */
    public function with(array $changes): self
    {
        /** @var Saved $next */
        $next = [...$this->toArray(), ...$changes];

        return new self($this->rev + 1, $next['crew'], $next['met'], $next['xp'], $next['forks'], $next['owed'], $next['unpaid'], $next['port'], $next['finds'], $next['paid'], $this->traits);
    }

    /** @param list<string> $traits */
    public function carrying(array $traits): self
    {
        return $traits === $this->traits ? $this : new self(...[...get_object_vars($this), 'traits' => $traits]);
    }

    /** @return Saved */
    public function toArray(): array
    {
        return ['rev' => $this->rev, 'crew' => $this->crew, 'met' => $this->met, 'xp' => $this->xp, 'forks' => $this->forks, 'owed' => $this->owed, 'unpaid' => $this->unpaid, 'port' => $this->port, 'finds' => $this->finds, 'paid' => $this->paid];
    }

    /** @return array<string,mixed> what the database and the API both write */
    public function jsonSerialize(): array
    {
        return [...$this->toArray(), 'xp' => (object) $this->xp, 'forks' => (object) $this->forks];
    }

    /** @param list<string> $traits */
    public static function read(?string $json, array $traits = []): self
    {
        if (null === $json) {
            return new self(traits: $traits);
        }
        /** @var Saved $saved */
        $saved = json_decode($json, true, 8, \JSON_THROW_ON_ERROR);

        return new self(...$saved, traits: $traits);
    }
}
