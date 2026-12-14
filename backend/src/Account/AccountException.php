<?php

declare(strict_types=1);

namespace App\Account;

/** A refused account operation. The code is stable for API clients; the message is for people. */
final class AccountException extends \DomainException
{
    public function __construct(public readonly string $errorCode, string $message)
    {
        parent::__construct($message);
    }

    public static function displayNameTaken(): self
    {
        return new self('display_name_taken', 'Another captain already uses this name.');
    }

    public static function wrongPassword(): self
    {
        return new self('wrong_password', 'The current password is not correct.');
    }

    public static function invalidToken(): self
    {
        return new self('invalid_token', 'This link is invalid or has expired. Ask for a new one.');
    }
}
