<?php

declare(strict_types=1);

namespace App\Guest;

/** POST /api/v1/auth/guest refused: guest play closed or the guest cap reached. */
final class GuestRefused extends \RuntimeException
{
    public function __construct(public readonly string $errorCode, string $message, public readonly int $status)
    {
        parent::__construct($message);
    }
}
