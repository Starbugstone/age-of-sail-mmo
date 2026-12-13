<?php

declare(strict_types=1);

namespace App\Movement;

/** One step of the server wind forecast. $nextChangeMs is the UTC millisecond of the next step. */
final class Wind
{
    public function __construct(
        public readonly int $rev,
        public readonly float $fromDeg,
        public readonly float $kn,
        public readonly string $sea,
        public readonly int $nextChangeMs,
        public readonly ?string $source = null,
        public readonly bool $stale = false,
    ) {
    }

    public function speedMs(): float
    {
        return $this->kn * Sailing::MS_PER_KNOT;
    }

    public function fromRad(): float
    {
        return deg2rad($this->fromDeg);
    }

    /** @return array{rev: int, fromDeg: float, kn: float, sea: string, source?: string, stale?: bool} */
    public function toArray(): array
    {
        $fields = ['rev' => $this->rev, 'fromDeg' => $this->fromDeg, 'kn' => $this->kn, 'sea' => $this->sea];

        return null === $this->source ? $fields : $fields + ['source' => $this->source, 'stale' => $this->stale];
    }
}
