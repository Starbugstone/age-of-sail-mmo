<?php

declare(strict_types=1);

namespace App\Story;

use App\Market\MarketRefusal;

/** The refusals of docs/api.md#stories, answered like those of every other command that can pay. */
final class StoryRefusal
{
    private const MESSAGES = [
        'story_gone' => 'That moment has passed.',
        'story_needs' => 'Nobody aboard can do that.',
        'story_short' => 'You do not have what that takes.',
        'story_busy' => 'Not now: the ship needs her captain.',
        'story_moving' => 'Bring the ship to a stop first.',
        'ornament_unknown' => 'That is not yours to put up.',
    ];

    private function __construct()
    {
    }

    /** @param key-of<self::MESSAGES> $code */
    public static function of(string $code): MarketRefusal
    {
        return new MarketRefusal($code, self::MESSAGES[$code]);
    }
}
