<?php

declare(strict_types=1);

namespace App\Captain;

/**
 * INTERIM berth claim (captain_berth_claim): where the game client says the captain is moored,
 * where the captain last left from and when. Retired when server movement owns docking.
 */
final class BerthClaim
{
    public const SPAWN = 'spawn';

    public function __construct(
        public readonly ?string $dockedAt,
        public readonly string $originId,
        public readonly int $departedAtMs,
        public readonly int $rejectedDocks = 0,
    ) {
    }

    public static function atSpawn(int $nowMs): self
    {
        return new self(null, self::SPAWN, $nowMs);
    }
}
