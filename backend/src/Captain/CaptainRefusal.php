<?php

declare(strict_types=1);

namespace App\Captain;

/** A captain roster change the rules refuse (limit, name, home port), with a stable code. */
final class CaptainRefusal extends \RuntimeException
{
    public function __construct(public readonly string $codeName, string $message)
    {
        parent::__construct($message);
    }
}
