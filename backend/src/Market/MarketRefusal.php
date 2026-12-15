<?php

declare(strict_types=1);

namespace App\Market;

final class MarketRefusal extends \RuntimeException
{
    /** @param array<string,int|string> $extra further members of the error object, such as a new quote */
    public function __construct(public readonly string $reason, string $message, int $status = 409, public readonly array $extra = [])
    {
        parent::__construct($message, $status);
    }
}
