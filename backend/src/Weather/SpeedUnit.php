<?php

declare(strict_types=1);

namespace App\Weather;

enum SpeedUnit: string
{
    case MetresPerSecond = 'm/s';
    case KilometresPerHour = 'km/h';
    case Knots = 'kn';
    case MilesPerHour = 'mph';

    /** The unit for a label as weather APIs write it ("ms", "kmh", "mp/h"...), or null if unknown. */
    public static function fromLabel(string $label): ?self
    {
        return match (strtolower(trim($label))) {
            'm/s', 'ms' => self::MetresPerSecond,
            'km/h', 'kmh', 'kph' => self::KilometresPerHour,
            'kn', 'kt', 'kts', 'knots' => self::Knots,
            'mph', 'mp/h' => self::MilesPerHour,
            default => null,
        };
    }

    public function toMs(float $value): float
    {
        return match ($this) {
            self::MetresPerSecond => $value,
            self::KilometresPerHour => $value / 3.6,
            self::Knots => $value * 1852 / 3600,
            self::MilesPerHour => $value * 0.44704,
        };
    }
}
