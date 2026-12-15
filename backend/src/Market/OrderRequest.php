<?php

declare(strict_types=1);

namespace App\Market;

use App\Economy\CommandInput;
use App\Shipyard\Refits;

/** Preserve JSON types through deserialization. A fractional quantity must never round to an integer. */
final class OrderRequest
{
    public function __construct(
        public mixed $commandId = null,
        public mixed $commodity = null,
        public mixed $side = null,
        public mixed $units = null,
        public mixed $total = null,
        public mixed $epoch = null,
    ) {
    }

    /** @return array{commodity:string,side:string,units:int,total:int,epoch:int}|null */
    public function order(): ?array
    {
        $commodity = CommandInput::catalogId($this->commodity);
        $units = CommandInput::quantity($this->units);
        $total = CommandInput::amountMinor($this->total);
        $side = $this->side;
        $epoch = $this->epoch;
        if (null === $commodity || null === $units || null === $total
            || !in_array($side, ['buy', 'sell', 'store', 'withdraw', 'cast', 'haul', 'refit'], true) || (in_array($side, ['store', 'withdraw'], true) && 0 !== $total) || !is_int($epoch) || $epoch <= 0) {
            return null;
        }

        if (in_array($side, ['cast', 'haul'], true) && ('fresh-fish' !== $commodity || 1 !== $units || 0 !== $total)) {
            return null;
        }
        if ('refit' === $side && (1 !== $units || !Refits::known($commodity))) {
            return null;
        }

        return compact('commodity', 'side', 'units', 'total', 'epoch');
    }
}
