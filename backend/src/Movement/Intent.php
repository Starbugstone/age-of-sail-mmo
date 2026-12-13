<?php

declare(strict_types=1);

namespace App\Movement;

/** The helm order a plan follows. Never carries a position, speed or time. */
final class Intent
{
    public const SAILS = ['full', 'reefed', 'furled'];

    public function __construct(
        public readonly int $seq,
        public readonly float $headingDeg,
        public readonly string $sails,
        public readonly bool $rowing,
    ) {
    }

    /** Hold the current heading with furled sails and no oars. */
    public static function hold(float $headingRad): self
    {
        return new self(0, round(rad2deg(Sailing::wrap($headingRad)), 4), 'furled', false);
    }

    public function withSeq(int $seq): self
    {
        return new self($seq, $this->headingDeg, $this->sails, $this->rowing);
    }

    /** @param array<array-key, mixed> $a */
    public static function fromArray(array $a): self
    {
        $sails = \is_string($a['sails'] ?? null) && \in_array($a['sails'], self::SAILS, true) ? $a['sails'] : 'furled';

        return new self(Json::int($a['seq'] ?? 0), Json::float($a['headingDeg'] ?? 0), $sails, true === ($a['rowing'] ?? false));
    }

    /** @return array{seq: int, headingDeg: float, sails: string, rowing: bool} */
    public function toArray(): array
    {
        return ['seq' => $this->seq, 'headingDeg' => $this->headingDeg, 'sails' => $this->sails, 'rowing' => $this->rowing];
    }
}
