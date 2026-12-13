<?php

declare(strict_types=1);

namespace App\Movement;

/**
 * Who sails a movement row: a signed-in captain (by account id) or a guest (by the guest key in
 * the Symfony session). Built by the controller from the session only, never from a request
 * body. See docs/movement-sync.md#guests.
 */
final class Actor
{
    public const CAPTAIN = 'captain';
    public const GUEST = 'guest';

    private function __construct(
        public readonly ?int $userId,
        public readonly ?string $guestKey,
        public readonly ?string $guestLabel,
    ) {
    }

    public static function captain(int $userId): self
    {
        return new self($userId, null, null);
    }

    public static function guest(string $guestKey, string $label): self
    {
        return new self(null, $guestKey, $label);
    }

    public function isGuest(): bool
    {
        return null !== $this->guestKey;
    }

    /** @return self::CAPTAIN|self::GUEST */
    public function kind(): string
    {
        return $this->isGuest() ? self::GUEST : self::CAPTAIN;
    }

    /** Rate-limiter key: guests and captains never share a bucket. */
    public function limiterKey(): string
    {
        return $this->isGuest() ? 'guest:'.$this->guestKey : 'user:'.$this->userId;
    }
}
