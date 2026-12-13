<?php

declare(strict_types=1);

namespace App\Presence;

use App\World\WorldMap;

/**
 * Checks a reported position before it is stored. Pure apart from the world definitions.
 * Speeds are tuning defaults: the fastest hull is 7.9 m/s with a 4.3 ground scale in the lab
 * (shared/data), so 60 m/s at sea leaves room for gusts without accepting teleports.
 */
final class PresenceRules
{
    public const MAX_SEA_SPEED_MS = 60.0;
    public const MAX_PORT_SPEED_MS = 15.0;
    public const JUMP_TOLERANCE_M = 50.0;
    public const PORT_EXTENT_M = 2000.0;

    public function __construct(private readonly WorldMap $world)
    {
    }

    /** Returns an error code, or null when the position lies inside a scene the world defines. */
    public function check(PresenceReport $report): ?string
    {
        [$kind, $id] = explode(':', $report->sceneId, 2) + [1 => ''];
        if (!is_finite($report->x) || !is_finite($report->z)) {
            return 'position_invalid';
        }
        if ('sea' === $kind) {
            $region = $this->world->region();
            if ($region['id'] !== $id) {
                return 'scene_unknown';
            }
            $b = $region['bounds'];
            if ($report->x < $b['minX'] || $report->x > $b['maxX'] || $report->z < $b['minZ'] || $report->z > $b['maxZ']) {
                return 'position_out_of_bounds';
            }

            return null;
        }
        if (null === $this->world->settlement($id)) {
            return 'scene_unknown';
        }
        if (abs($report->x) > self::PORT_EXTENT_M || abs($report->z) > self::PORT_EXTENT_M) {
            return 'position_out_of_bounds';
        }

        return null;
    }

    public static function isPlausibleMove(string $sceneId, float $fromX, float $fromZ, float $toX, float $toZ, int $elapsedMs): bool
    {
        $maxSpeed = str_starts_with($sceneId, 'sea:') ? self::MAX_SEA_SPEED_MS : self::MAX_PORT_SPEED_MS;
        $distance = hypot($toX - $fromX, $toZ - $fromZ);

        return $distance <= $maxSpeed * max(0, $elapsedMs) / 1000 + self::JUMP_TOLERANCE_M;
    }

    public static function normalizeHeading(float $deg): float
    {
        $h = fmod($deg, 360.0);

        return $h < 0 ? $h + 360.0 : $h;
    }
}
