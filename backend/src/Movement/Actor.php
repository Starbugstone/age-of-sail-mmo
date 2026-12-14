<?php

declare(strict_types=1);

namespace App\Movement;

/**
 * Who sails a movement row: a signed-in account's active captain (account id and captain id) or
 * a guest (by the guest key in the Symfony session). Built by the controller from the session and
 * the account's active captain only, never from a request body. See docs/movement-sync.md#guests
 * and docs/captains.md.
 */
final class Actor
{
    public const CAPTAIN = 'captain';
    public const GUEST = 'guest';

    private function __construct(
        public readonly ?int $userId,
        public readonly ?int $captainId,
        public readonly ?string $guestKey,
        public readonly ?string $guestLabel,
    ) {
    }

    public static function captain(int $userId, int $captainId): self
    {
        return new self($userId, $captainId, null, null);
    }

    public static function guest(string $guestKey, string $label): self
    {
        return new self(null, null, $guestKey, $label);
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

    /**
     * Rate-limiter key: guests and captains never share a bucket. Each captain has their own, so
     * an account sailing several captains in several tabs paces each ship like one.
     */
    public function limiterKey(): string
    {
        return match (true) {
            $this->isGuest() => 'guest:'.$this->guestKey,
            null !== $this->captainId && $this->captainId > 0 => 'captain:'.$this->captainId,
            default => 'user:'.$this->userId,
        };
    }
}
