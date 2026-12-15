<?php

declare(strict_types=1);

namespace App\Market;

final readonly class ProductRequest
{
    public function __construct(public mixed $ports = null)
    {
    }

    /** @return non-empty-list<string> */
    public function portIds(): array
    {
        if (\is_string($this->ports) && 1 === preg_match('/^gn-[0-9]{1,10}(?:,gn-[0-9]{1,10}){0,7}$/D', $this->ports)) {
            $ids = explode(',', $this->ports);
            if (\count($ids) === \count(array_unique($ids))) {
                return $ids;
            }
        }

        throw new MarketRefusal('invalid_ports', 'Select one to eight distinct ports.', 422);
    }
}
