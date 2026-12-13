<?php

declare(strict_types=1);

namespace App\Weather;

/** A provider value the service refuses. The region keeps its last good snapshot, marked stale. */
final class InvalidObservation extends \DomainException
{
    public function __construct(public readonly string $reason, string $message)
    {
        parent::__construct($message);
    }
}
