<?php

declare(strict_types=1);

namespace App\Economy;

/**
 * A command that did not reach the rules: no captain, a suspended account, or the database
 * stayed busy after the retries. Nothing was written. Mapped to a stable error code.
 */
final class CommandAborted extends \RuntimeException
{
    private function __construct(
        public readonly string $errorCode,
        string $message,
        public readonly int $status,
        public readonly ?int $retryAfterSeconds = null,
    ) {
        parent::__construct($message);
    }

    public static function captainMissing(): self
    {
        return new self('captain_missing', 'Commission your captain first.', 404);
    }

    public static function accountSuspended(): self
    {
        return new self('account_suspended', 'This account is suspended.', 403);
    }

    public static function busy(): self
    {
        return new self('busy', 'The harbour master is busy. Try again.', 503, 1);
    }
}
