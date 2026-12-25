<?php

declare(strict_types=1);

namespace App\Guest;

use App\Movement\MovementStore;
use App\Settings\GameSettings;
use Psr\Clock\ClockInterface;
use Symfony\Component\HttpFoundation\Request;
use Symfony\Component\HttpFoundation\Session\SessionInterface;

/**
 * The guest identity in the Symfony session (docs/movement-sync.md#guests). Identity always
 * comes from here, never from a request body. Signing in or out ends it.
 */
final class GuestSession
{
    public const ATTRIBUTE = 'aos_guest';

    /** A guest whose connection drops finds the ship where she stopped for this long after her lease ends. */
    public const RETURN_MS = 1_800_000;

    /** An administrator-removed guest ship stays as a tombstone this long before a purge. */
    public const REMOVED_KEEP_MS = 3_600_000;

    public function __construct(
        private readonly MovementStore $store,
        private readonly GameSettings $guestPlay,
        private readonly ClockInterface $clock,
        private readonly int $maxConcurrentGuests,
    ) {
    }

    /** The guest of this request's session. A request without a session cookie never starts one here. */
    public function current(Request $request): ?GuestIdentity
    {
        if (!$request->hasSession() || !$request->hasPreviousSession()) {
            return null;
        }

        return self::of($request->getSession());
    }

    public static function of(SessionInterface $session): ?GuestIdentity
    {
        return GuestIdentity::fromSession($session->get(self::ATTRIBUTE));
    }

    /**
     * Starts a guest identity, or returns the one this session already holds (an idempotent
     * retry). Callers rate-limit per IP first.
     *
     * @return array{GuestIdentity, bool} the identity and whether it is new
     *
     * @throws GuestRefused
     */
    public function start(SessionInterface $session): array
    {
        if (!$this->guestPlay->guestPlayEnabled()) {
            throw new GuestRefused('guest_play_closed', 'Guest play is closed. Sign in to sail.', 403);
        }
        $existing = self::of($session);
        if (null !== $existing) {
            return [$existing, false];
        }
        $now = $this->now();
        // Keeps the table small without cron.
        $this->store->purgeGuests($now - self::RETURN_MS, $now - self::REMOVED_KEEP_MS);
        if ($this->store->liveGuestCount($now) >= $this->maxConcurrentGuests) {
            throw new GuestRefused('guest_capacity', 'The shared sea is full of guests. Try again shortly, or sign in.', 503);
        }
        $guest = GuestIdentity::create($now);
        // A new identity gets a new session id (no fixation of a guest key).
        $session->migrate(true);
        $session->set(self::ATTRIBUTE, $guest->toSession());

        return [$guest, true];
    }

    /** Ends the guest identity and removes its ship at once. Nothing of it is kept. */
    public function end(SessionInterface $session): void
    {
        $guest = self::of($session);
        if (null === $guest) {
            return;
        }
        $session->remove(self::ATTRIBUTE);
        $session->remove(\App\Market\MarketBook::SESSION);
        $this->store->withLockedRow($guest->actor(), function (?array $row): void {
            if (null !== $row && null === $row['removed_at_ms']) {
                $this->store->deleteGuest($row['id']);
            }
        });
    }

    private function now(): int
    {
        return (int) $this->clock->now()->format('Uv');
    }
}
