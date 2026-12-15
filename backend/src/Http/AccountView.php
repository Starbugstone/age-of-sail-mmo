<?php

declare(strict_types=1);

namespace App\Http;

use App\Entity\User;

/** The account fields a player may see about themselves. */
final class AccountView
{
    private function __construct()
    {
    }

    /** @return array{id: int|null, email: string, displayName: string, emailVerified: bool, admin: bool, createdAt: string, sound: array{muted: bool, volume: int, ambient: int, effects: int, revision: int}} */
    public static function of(User $user): array
    {
        return [
            'id' => $user->getId(),
            'email' => $user->getEmail(),
            'displayName' => $user->getDisplayName(),
            'emailVerified' => $user->isEmailVerified(),
            'admin' => $user->isAdmin(),
            'createdAt' => $user->getCreatedAt()->format(\DATE_ATOM),
            'sound' => $user->soundPreferences(),
        ];
    }
}
