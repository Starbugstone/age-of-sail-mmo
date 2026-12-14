<?php

declare(strict_types=1);

namespace App\Movement;

/**
 * Voyage state at the start of step $step, at $t = t0 + step · voyageStepMs
 * (docs/movement-sync.md#checkpoints). The pose keeps full double precision and its water speed,
 * so the next step continues exactly where the last one ended. Once the voyage has ended
 * ($status arrived or stopped) the pose is the final one, at rest, and $endedAtMs says when.
 */
final class VoyageCheckpoint
{
    public const SAILING = 'sailing';
    public const ARRIVED = 'arrived';
    /** Ended short of the route: at the coast or the chart edge, or after voyageMaxMs. */
    public const STOPPED = 'stopped';

    public function __construct(
        public readonly int $step,
        public readonly int $t,
        public readonly Pose $pose,
        public readonly int $index,
        public readonly string $status,
        /** World metres sailed since the voyage started. */
        public readonly float $sailedM,
        public readonly ?int $endedAtMs = null,
        /** Why a voyage ended: 'arrived', 'coast', 'edge' or 'expired'. */
        public readonly ?string $end = null,
        /** Step during which the voyage ended. */
        public readonly ?int $endStep = null,
    ) {
    }

    public static function start(VoyageCourse $course): self
    {
        return new self(0, $course->t0, $course->start, 0, self::SAILING, 0.0);
    }

    public function sailing(): bool
    {
        return self::SAILING === $this->status;
    }

    /** The same ended state, carried to a later step boundary. */
    public function carriedTo(int $step, int $t): self
    {
        return new self($step, $t, $this->pose, $this->index, $this->status, $this->sailedM, $this->endedAtMs, $this->end, $this->endStep);
    }

    /** @param array<array-key, mixed> $a */
    public static function fromArray(array $a): self
    {
        $p = Json::arr($a['pose'] ?? null);
        $status = Json::str($a['status'] ?? null);
        if (!\in_array($status, [self::SAILING, self::ARRIVED, self::STOPPED], true)) {
            throw new \UnexpectedValueException('Unknown voyage checkpoint status.');
        }

        return new self(
            Json::int($a['step'] ?? null),
            Json::int($a['t'] ?? null),
            new Pose(Json::float($p['x'] ?? null), Json::float($p['z'] ?? null), Json::float($p['h'] ?? null), Json::float($p['v'] ?? null)),
            Json::int($a['index'] ?? null),
            $status,
            Json::float($a['sailedM'] ?? null),
            isset($a['endedAtMs']) ? Json::int($a['endedAtMs']) : null,
            isset($a['end']) ? Json::str($a['end']) : null,
            isset($a['endStep']) ? Json::int($a['endStep']) : null,
        );
    }

    /** @return array<string, mixed> */
    public function toArray(): array
    {
        return array_filter([
            'step' => $this->step,
            't' => $this->t,
            'pose' => $this->pose->toArray(),
            'index' => $this->index,
            'status' => $this->status,
            'sailedM' => $this->sailedM,
            'endedAtMs' => $this->endedAtMs,
            'end' => $this->end,
            'endStep' => $this->endStep,
        ], static fn (mixed $v): bool => null !== $v);
    }
}
