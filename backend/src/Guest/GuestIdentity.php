<?php

declare(strict_types=1);

namespace App\Guest;

use App\Movement\Actor;

/**
 * A guest's server-generated identity, kept in the Symfony session only (no user_account row).
 * The key is 128 random bits and never leaves the server; the label is what other players see.
 */
final class GuestIdentity
{
    private const KEY = '/^[0-9a-f]{32}$/';

    public function __construct(
        public readonly string $key,
        public readonly string $label,
        public readonly int $startedAtMs,
    ) {
    }

    public static function create(int $nowMs): self
    {
        return new self(bin2hex(random_bytes(16)), 'Guest '.random_int(1000, 9999), $nowMs);
    }

    /** @return array{key: string, label: string, startedAtMs: int} */
    public function toSession(): array
    {
        return ['key' => $this->key, 'label' => $this->label, 'startedAtMs' => $this->startedAtMs];
    }

    /** Null for anything that is not a guest written by toSession(). */
    public static function fromSession(mixed $value): ?self
    {
        if (!\is_array($value) || !\is_string($value['key'] ?? null) || !\is_string($value['label'] ?? null) || !\is_int($value['startedAtMs'] ?? null)) {
            return null;
        }
        if (1 !== preg_match(self::KEY, $value['key']) || 1 !== preg_match('/^Guest \d{4}$/', $value['label'])) {
            return null;
        }

        return new self($value['key'], $value['label'], $value['startedAtMs']);
    }

    public function actor(): Actor
    {
        return Actor::guest($this->key, $this->label);
    }

    /** @return array{label: string} The only guest fields a client ever sees. */
    public function toArray(): array
    {
        return ['label' => $this->label];
    }
}
