<?php

declare(strict_types=1);

namespace App\Movement;

/**
 * A stored and sent movement plan (docs/movement-sync.md#trajectory). toArray() is exactly the
 * JSON clients receive; the roster form drops the owner's intent.
 *
 * @phpstan-type WindArray array{rev: int, fromDeg: float, kn: float, sea: string, source?: string, stale?: bool, cloud?: float, rain?: float}
 */
final class Plan
{
    public const VERSION = 1;
    /** `end` of a plan that stops at its waypoint (docs/movement-sync.md#arrival). */
    public const ARRIVED = 'arrived';
    /** A stationary interval ending when the Kraken lets go. */
    public const GRIP = 'grip';

    /**
     * @param list<Leg> $legs
     * @param WindArray $wind
     */
    public function __construct(
        public readonly int $actorId,
        public readonly string $sceneId,
        public readonly int $epoch,
        public readonly int $rev,
        public readonly int $t0,
        public readonly Pose $start,
        public readonly array $legs,
        public readonly int $endMs,
        public readonly string $end,
        public readonly array $wind,
        public readonly Intent $intent,
        /** A fixed obstacle has a known release time, unlike another ship. */
        public readonly ?int $contactUntilMs = null,
    ) {
    }

    public static function fromPath(PlannedPath $path, int $actorId, string $sceneId, int $epoch, int $rev, Wind $wind, Intent $intent): self
    {
        return new self($actorId, $sceneId, $epoch, $rev, $path->t0, $path->start, $path->legs, $path->endMs, $path->end, $wind->toArray(), $intent);
    }

    public function evaluate(int $tMs): Pose
    {
        return Trajectory::evaluate($this->t0, $this->start, $this->legs, $tMs);
    }

    /** @param array<array-key, mixed> $a */
    public static function fromArray(array $a): self
    {
        $start = Json::arr($a['start'] ?? null);
        $wind = Json::arr($a['wind'] ?? null);
        $weather = isset($wind['source']) ? ['source' => Json::str($wind['source']), 'stale' => true === ($wind['stale'] ?? false)] : [];
        if (isset($wind['cloud'])) {
            $weather += ['cloud' => Json::float($wind['cloud']), 'rain' => Json::float($wind['rain'] ?? 0.0)];
        }

        return new self(
            Json::int($a['actorId'] ?? null),
            Json::str($a['sceneId'] ?? null),
            Json::int($a['epoch'] ?? null),
            Json::int($a['rev'] ?? null),
            Json::int($a['t0'] ?? null),
            new Pose(Json::float($start['x'] ?? null), Json::float($start['z'] ?? null), Json::float($start['h'] ?? null), Json::float($start['v'] ?? null)),
            array_map(static function (mixed $leg): Leg {
                $l = Json::arr($leg);

                return new Leg(Json::int($l['ms'] ?? null), Json::float($l['w'] ?? null), Json::float($l['vt'] ?? null), Json::float($l['tau'] ?? null), Json::float($l['s'] ?? null), isset($l['drive']) ? Json::str($l['drive']) : null);
            }, array_values(Json::arr($a['legs'] ?? null))),
            Json::int($a['endMs'] ?? null),
            Json::str($a['end'] ?? null),
            ['rev' => Json::int($wind['rev'] ?? null), 'fromDeg' => Json::float($wind['fromDeg'] ?? null), 'kn' => Json::float($wind['kn'] ?? null), 'sea' => Json::str($wind['sea'] ?? null)] + $weather,
            Intent::fromArray(Json::arr($a['intent'] ?? null)),
            isset($a['contactUntilMs']) ? Json::int($a['contactUntilMs']) : null,
        );
    }

    /** @return array<string, mixed> */
    public function toArray(bool $withIntent = true): array
    {
        $plan = [
            'v' => self::VERSION,
            'actorId' => $this->actorId,
            'sceneId' => $this->sceneId,
            'epoch' => $this->epoch,
            'rev' => $this->rev,
            't0' => $this->t0,
            'start' => $this->start->toArray(),
            'legs' => array_map(static fn (Leg $leg): array => $leg->toArray($withIntent), $this->legs),
            'endMs' => $this->endMs,
            'end' => $this->end,
            'wind' => $this->wind,
        ];
        if ($withIntent) {
            $plan['intent'] = $this->intent->toArray();
            if (null !== $this->contactUntilMs) {
                $plan['contactUntilMs'] = $this->contactUntilMs;
            }
        }

        return $plan;
    }
}
