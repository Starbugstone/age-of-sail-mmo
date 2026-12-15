<?php

declare(strict_types=1);

namespace App\Movement;

/**
 * One step of the server wind forecast. $nextChangeMs is the UTC millisecond of the next step.
 * $cloud (0 to 1) and $rainMm come from the regional observation and only drive the sky the
 * client paints (docs/weather-service.md#sky-on-the-client); no movement rule reads them.
 */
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
        public readonly ?float $cloud = null,
        public readonly ?float $rainMm = null,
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

    /** @return array{rev: int, fromDeg: float, kn: float, sea: string, source?: string, stale?: bool, cloud?: float, rain?: float} */
    public function toArray(): array
    {
        $fields = ['rev' => $this->rev, 'fromDeg' => $this->fromDeg, 'kn' => $this->kn, 'sea' => $this->sea];
        if (null !== $this->source) {
            $fields += ['source' => $this->source, 'stale' => $this->stale];
        }
        // A sky without a cloud reading keeps the client's sea-state preset, rain included.
        if (null !== $this->cloud) {
            $fields += ['cloud' => $this->cloud, 'rain' => $this->rainMm ?? 0.0];
        }

        return $fields;
    }
}
