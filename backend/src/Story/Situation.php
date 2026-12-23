<?php

declare(strict_types=1);

namespace App\Story;

/** Where the ship is by the server's own reckoning. `docked` is the port she lies at; an outpost is not one. */
final readonly class Situation
{
    public function __construct(
        public float $x,
        public float $z,
        public float $heading,
        public ?string $docked,
        public bool $night,
        public int $now,
    ) {
    }
}
