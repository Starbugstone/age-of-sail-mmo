<?php

declare(strict_types=1);

namespace App\Movement;

/** A movement request the rules refuse. The code and status follow docs/movement-sync.md#api. */
final class MovementException extends \RuntimeException
{
    private const MESSAGES = [
        'encounter_closed' => ['This ship is no longer fighting the Kraken.', 409],
        'encounter_stale' => ['The fight has moved on. Check the latest warning.', 409],
        'order_unavailable' => ['The crew cannot carry out that order now.', 409],
        'offline_encounter' => ['An armed crew is challenging you. Resolve the encounter before sailing offline.', 409],
        'offline_pursued' => ['An armed rival is pursuing you. Sail clear before going offline.', 409],
        'offline_hostile' => ['A hostile ship is nearby. Sail clear before going offline.', 409],
        'offline_cooldown' => ['Your last challenge was too recent. Wait before sailing offline.', 409],
        'anchored' => ['Weigh anchor before sailing.', 409],
        'too_fast' => ['Slow below 1 kn to anchor.', 409],
        'too_deep' => ['Anchor in water no deeper than 40 m. Try a fishing ground.', 409],
        'not_at_quay' => ['Cancel the pilot, furl sails and stow oars below 1 kn within 475 m of this quay.', 409],
        'out_of_range' => ['That ship is no longer within hailing distance.', 409],
        'not_joined' => ['Join the scene first.', 409],
        'superseded' => ['Another tab took control of this ship.', 409],
        'lease_expired' => ['The session lease ended. Join again.', 409],
        'scene_unknown' => ['The scene is not in the world data.', 422],
        'hull_unknown' => ['The hull is not in the ship catalogue.', 422],
        'guest_play_closed' => ['Guest play is closed. Your guest voyage has ended.', 403],
        'guest_removed' => ['A harbour master removed this guest ship.', 403],
        'guest_capacity' => ['The shared sea is full of guests. Try again shortly, or sign in.', 503],
        'registered_only' => ['Voyages are for registered captains.', 403],
        'route_blocked' => ['A leg of this route crosses land or runs too close to the shore. Add a waypoint around it.', 422],
        'idempotency_conflict' => ['That command id was already used for a different order.', 409],
        'validation_failed' => ['Check the highlighted fields.', 422],
    ];

    /**
     * @param array<string, string> $fields field errors, as validation_failed carries them
     * @param array<string, int>    $extra  extra members of the error body, e.g. the refused leg
     */
    private function __construct(public readonly string $errorCode, string $message, public readonly int $status, public readonly array $fields = [], public readonly array $extra = [])
    {
        parent::__construct($message);
    }

    /** route_blocked naming the first refused leg (0 runs from the ship to the first waypoint). */
    public static function routeBlocked(int $leg): self
    {
        [$message, $status] = self::MESSAGES['route_blocked'];

        return new self('route_blocked', $message, $status, [], ['leg' => $leg]);
    }

    /** @param array<string, string> $fields */
    public static function invalid(array $fields): self
    {
        [$message, $status] = self::MESSAGES['validation_failed'];

        return new self('validation_failed', $message, $status, $fields);
    }

    public static function of(string $code): self
    {
        [$message, $status] = self::MESSAGES[$code] ?? throw new \InvalidArgumentException(\sprintf('Unknown movement error "%s".', $code));

        return new self($code, $message, $status);
    }
}
