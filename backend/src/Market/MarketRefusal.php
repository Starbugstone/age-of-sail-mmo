<?php

declare(strict_types=1);

namespace App\Market;

final class MarketRefusal extends \RuntimeException
{
    public function __construct(public readonly string $reason, string $message, int $status = 409)
    {
        parent::__construct($message, $status);
    }
}
