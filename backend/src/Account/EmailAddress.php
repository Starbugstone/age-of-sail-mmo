<?php

declare(strict_types=1);

namespace App\Account;

final class EmailAddress
{
    private function __construct()
    {
    }

    /** Accounts are looked up by the trimmed, lower-cased address. */
    public static function normalize(string $email): string
    {
        return mb_strtolower(trim($email));
    }
}
