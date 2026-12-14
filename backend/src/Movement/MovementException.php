<?php

declare(strict_types=1);

namespace App\Movement;

/** A movement request the rules refuse. The code and status follow docs/movement-sync.md#api. */
final class MovementException extends \RuntimeException
{
    private const MESSAGES = [
        'not_joined' => ['Join the scene first.', 409],
        'superseded' => ['Another tab took control of this ship.', 409],
        'lease_expired' => ['The session lease ended. Join again.', 409],
        'scene_unknown' => ['The scene is not in the world data.', 422],
        'hull_unknown' => ['The hull is not in the ship catalogue.', 422],
        'guest_play_closed' => ['Guest play is closed. Your guest voyage has ended.', 403],
        'guest_removed' => ['A harbour master removed this guest ship.', 403],
        'guest_capacity' => ['The shared sea is full of guests. Try again shortly, or sign in.', 503],
    ];

    private function __construct(public readonly string $errorCode, string $message, public readonly int $status)
    {
        parent::__construct($message);
    }

    public static function of(string $code): self
    {
        [$message, $status] = self::MESSAGES[$code] ?? throw new \InvalidArgumentException(\sprintf('Unknown movement error "%s".', $code));

        return new self($code, $message, $status);
    }
}
