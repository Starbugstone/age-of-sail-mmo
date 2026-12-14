<?php

declare(strict_types=1);

namespace App\Movement;

/** The helm order a plan follows. A stop is a destination only. The server owns position, speed and time. */
final class Intent
{
    public const SAILS = ['full', 'reefed', 'furled'];

    /** @param array{x:float,z:float}|null $stopAt */
    public function __construct(
        public readonly int $seq,
        public readonly float $headingDeg,
        public readonly string $sails,
        public readonly bool $rowing,
        public readonly ?array $stopAt = null,
    ) {
    }

    /**
     * Hold the current heading with furled sails and no oars.
     *
     * @param array{x:float,z:float}|null $stopAt completed local pilot destination, if any
     */
    public static function hold(float $headingRad, ?array $stopAt = null): self
    {
        return new self(0, round(rad2deg(Sailing::wrap($headingRad)), 4), 'furled', false, $stopAt);
    }

    public function withSeq(int $seq): self
    {
        return new self($seq, $this->headingDeg, $this->sails, $this->rowing, $this->stopAt);
    }

    /** @param array<array-key, mixed> $a */
    public static function fromArray(array $a): self
    {
        $sails = \is_string($a['sails'] ?? null) && \in_array($a['sails'], self::SAILS, true) ? $a['sails'] : 'furled';

        $stop = isset($a['stopAt']) ? Json::arr($a['stopAt']) : null;

        return new self(
            Json::int($a['seq'] ?? 0),
            Json::float($a['headingDeg'] ?? 0),
            $sails,
            true === ($a['rowing'] ?? false),
            null === $stop ? null : ['x' => Json::float($stop['x']), 'z' => Json::float($stop['z'])],
        );
    }

    /** @return array{seq: int, headingDeg: float, sails: string, rowing: bool, stopAt?: array{x: float, z: float}} */
    public function toArray(): array
    {
        $order = ['seq' => $this->seq, 'headingDeg' => $this->headingDeg, 'sails' => $this->sails, 'rowing' => $this->rowing];
        if (null !== $this->stopAt) {
            $order['stopAt'] = $this->stopAt;
        }

        return $order;
    }
}
