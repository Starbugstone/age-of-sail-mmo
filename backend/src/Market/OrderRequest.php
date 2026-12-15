<?php

declare(strict_types=1);

namespace App\Market;

use App\Economy\CommandInput;
use App\Shipyard\Refits;

/**
 * Preserve JSON types through deserialization. A fractional quantity must never round to an integer.
 *
 * @phpstan-type Order array{commodity:string,side:string,units:int,epoch:int,maxTotal?:int,minTotal?:int,total?:int}
 */
final class OrderRequest
{
    /** Every order names these; a buy adds maxTotal, a sale minTotal, a refit its exact total, a transfer or a catch nothing. */
    private const FIELDS = ['commandId', 'commodity', 'epoch', 'side', 'units'];

    public function __construct(
        public mixed $commandId = null,
        public mixed $commodity = null,
        public mixed $side = null,
        public mixed $units = null,
        public mixed $maxTotal = null,
        public mixed $minTotal = null,
        public mixed $total = null,
        public mixed $epoch = null,
    ) {
    }

    /**
     * @param list<int|string> $keys the members the client sent: exactly the fields of its side
     *
     * @return Order|null
     */
    public function order(array $keys): ?array
    {
        $commodity = CommandInput::catalogId($this->commodity);
        $units = CommandInput::quantity($this->units);
        $side = $this->side;
        $epoch = $this->epoch;
        if (null === $commodity || null === $units || !in_array($side, ['buy', 'sell', 'store', 'withdraw', 'cast', 'haul', 'refit'], true) || !is_int($epoch) || $epoch <= 0) {
            return null;
        }
        $limit = ['buy' => 'maxTotal', 'sell' => 'minTotal', 'refit' => 'total'][$side] ?? null;
        $expected = null === $limit ? self::FIELDS : [...self::FIELDS, $limit];
        sort($expected);
        sort($keys);
        if ($keys !== $expected || (in_array($side, ['cast', 'haul'], true) && ('fresh-fish' !== $commodity || 1 !== $units))) {
            return null;
        }
        if ('refit' === $side && (1 !== $units || !Refits::known($commodity))) {
            return null;
        }
        $order = compact('commodity', 'side', 'units', 'epoch');
        if (null !== $limit) {
            $total = CommandInput::amountMinor($this->{$limit});
            if (null === $total) {
                return null;
            }
            $order[$limit] = $total;
        }

        return $order;
    }
}
