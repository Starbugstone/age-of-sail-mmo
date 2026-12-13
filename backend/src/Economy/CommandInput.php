<?php

declare(strict_types=1);

namespace App\Economy;

/**
 * Strict checks for values decoded from a JSON command body. Each returns the value or null, so
 * callers collect field errors and answer 422 before any lock is taken. No coercion: "5", 5.0,
 * 1e3, true and null are not quantities.
 */
final class CommandInput
{
    public const QUANTITY_MAX = 10_000;
    public const ID_PATTERN = '/^[a-z0-9]+(?:-[a-z0-9]+)*$/D';
    public const ID_MAX_LENGTH = 32;
    public const KEY_PATTERN = '/^[A-Za-z0-9_-]{16,64}$/D';

    private function __construct()
    {
    }

    /** A JSON integer from 1 to QUANTITY_MAX. */
    public static function quantity(mixed $value): ?int
    {
        return \is_int($value) && $value >= 1 && $value <= self::QUANTITY_MAX ? $value : null;
    }

    /** A JSON integer amount of soldi from 0 to 10^12 (client price limits). */
    public static function amountMinor(mixed $value): ?int
    {
        return \is_int($value) && $value >= 0 && $value <= Effects::MAX_BALANCE ? $value : null;
    }

    /** Shape of a shared-data id (commodity, hull, outfit, settlement). Existence is the catalogue's job. */
    public static function catalogId(mixed $value): ?string
    {
        return \is_string($value) && \strlen($value) <= self::ID_MAX_LENGTH && 1 === preg_match(self::ID_PATTERN, $value) ? $value : null;
    }

    /** A client idempotency key: 16 to 64 of A-Z a-z 0-9 _ - (a UUID v4 fits). */
    public static function commandKey(mixed $value): ?string
    {
        return \is_string($value) && 1 === preg_match(self::KEY_PATTERN, $value) ? $value : null;
    }

    public static function bool(mixed $value): ?bool
    {
        return \is_bool($value) ? $value : null;
    }
}
