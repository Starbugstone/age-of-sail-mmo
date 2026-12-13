<?php

declare(strict_types=1);

namespace App\Economy;

/**
 * A business refusal: nothing was written. The code is stable and documented in docs/api.md;
 * the controller sends it with the captain's current state so the client can reconcile.
 */
final class Rejection
{
    /** @param array<string, scalar|null> $details extra fields for the error body, e.g. ['retryAfterMs' => 1200] */
    public function __construct(
        public readonly string $code,
        public readonly string $message,
        public readonly int $status = 409,
        public readonly array $details = [],
    ) {
        if (1 !== preg_match('/^[a-z][a-z_]{1,47}$/D', $code)) {
            throw new \InvalidArgumentException(\sprintf('Rejection code "%s" is not a stable snake_case code.', $code));
        }
        if ($status < 400 || $status > 499) {
            throw new \InvalidArgumentException('A rejection is a 4xx answer.');
        }
    }

    public static function invalid(string $code, string $message): self
    {
        return new self($code, $message, 422);
    }
}
