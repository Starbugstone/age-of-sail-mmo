<?php

declare(strict_types=1);

namespace App\Market;

final readonly class HistoryRequest
{
    public function __construct(public mixed $port = null)
    {
    }

    /** One port, or null for the map average. */
    public function portId(): ?string
    {
        if (null === $this->port) {
            return null;
        }
        if (\is_string($this->port) && 1 === preg_match('/^gn-[0-9]{1,10}$/D', $this->port)) {
            return $this->port;
        }

        throw new MarketRefusal('invalid_port', 'Select one port or the map average.', 422);
    }
}
