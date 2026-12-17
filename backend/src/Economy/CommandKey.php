<?php

declare(strict_types=1);

namespace App\Economy;

/**
 * Idempotency key of one command: the client's commandId plus the SHA-256 of the canonical
 * command name and parameters. Same id and hash: replay. Same id, other hash: conflict.
 */
final class CommandKey
{
    private function __construct(
        public readonly string $commandId,
        public readonly string $requestHash,
    ) {
    }

    /** @param array<string, mixed> $params */
    public static function of(string $commandId, string $command, array $params): self
    {
        if (null === CommandInput::commandKey($commandId) && !str_starts_with($commandId, 'server:')) {
            throw new \InvalidArgumentException('Validate the command key with CommandInput::commandKey() first.');
        }

        return new self($commandId, self::hash($command, $params));
    }

    /** @param array<string, mixed> $params */
    public static function hash(string $command, array $params): string
    {
        return hash('sha256', json_encode(self::canonical(['command' => $command, 'params' => $params]), \JSON_THROW_ON_ERROR | \JSON_UNESCAPED_SLASHES | \JSON_UNESCAPED_UNICODE), true);
    }

    private static function canonical(mixed $value): mixed
    {
        if (!\is_array($value)) {
            return $value;
        }
        if (!array_is_list($value)) {
            ksort($value, \SORT_STRING);
        }

        // Avoid first-class callable self::canonical(...) on PHP 8.3: php/php-src#26124.
        return array_map(static fn (mixed $item): mixed => self::canonical($item), $value);
    }
}
