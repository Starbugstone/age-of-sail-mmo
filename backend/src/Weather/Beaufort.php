<?php

declare(strict_types=1);

namespace App\Weather;

/** Beaufort force from m/s, the same limits as beaufort() in frontend/packages/contracts/src/math.ts. */
final class Beaufort
{
    /** Lower bound in m/s of forces 1 to 12. */
    private const LIMITS = [0.5, 1.6, 3.4, 5.5, 8.0, 10.8, 13.9, 17.2, 20.8, 24.5, 28.5, 32.7];

    public static function force(float $speedMs): int
    {
        foreach (self::LIMITS as $force => $limit) {
            if ($speedMs < $limit) {
                return $force;
            }
        }

        return 12;
    }
}
