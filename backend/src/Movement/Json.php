<?php

declare(strict_types=1);

namespace App\Movement;

/** Typed reads from decoded JSON (shared data files and stored plans). */
final class Json
{
    private function __construct()
    {
    }

    /** @return array<string, mixed> */
    public static function decode(string $raw): array
    {
        $data = json_decode($raw, true, 64, \JSON_THROW_ON_ERROR);
        if (!\is_array($data)) {
            throw new \UnexpectedValueException('Expected a JSON object.');
        }

        /** @var array<string, mixed> */
        return $data;
    }

    /** @return array<array-key, mixed> */
    public static function arr(mixed $value): array
    {
        return \is_array($value) ? $value : throw new \UnexpectedValueException('Expected a JSON array or object.');
    }

    public static function float(mixed $value): float
    {
        return \is_int($value) || \is_float($value) ? (float) $value : throw new \UnexpectedValueException('Expected a JSON number.');
    }

    public static function int(mixed $value): int
    {
        return \is_int($value) ? $value : throw new \UnexpectedValueException('Expected a JSON integer.');
    }

    public static function str(mixed $value): string
    {
        return \is_string($value) ? $value : throw new \UnexpectedValueException('Expected a JSON string.');
    }

    /** @return list<float> */
    public static function floats(mixed $value): array
    {
        // Avoid first-class callable self::float(...) on PHP 8.3: php/php-src#26124.
        return array_map(static fn (mixed $item): float => self::float($item), array_values(self::arr($value)));
    }
}
