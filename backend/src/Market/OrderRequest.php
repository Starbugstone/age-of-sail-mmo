<?php

declare(strict_types=1);

namespace App\Market;

use App\Economy\CommandInput;
use App\Shipyard\Refits;

/**
 * Preserve JSON types through deserialization. A fractional quantity must never round to an integer.
 *
 * @phpstan-type Order array{commodity:string,side:string,units:int,epoch:int,maxTotal?:int,minTotal?:int,total?:int,hullBefore?:int,conditionRevision?:int}
 */
final class OrderRequest
{
    /** A buy adds maxTotal, a sale minTotal, shipyard work an exact total and repairs the hull quote. */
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
        public mixed $hullBefore = null,
        public mixed $conditionRevision = null,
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
        if (null === $commodity || null === $units || !in_array($side, ['buy', 'sell', 'store', 'withdraw', 'cast', 'haul', 'refit', 'repair'], true) || !is_int($epoch) || $epoch <= 0) {
            return null;
        }
        $limit = ['buy' => 'maxTotal', 'sell' => 'minTotal', 'refit' => 'total', 'repair' => 'total'][$side] ?? null;
        $expected = null === $limit ? self::FIELDS : [...self::FIELDS, $limit];
        $order = compact('commodity', 'side', 'units', 'epoch');
        if ('repair' === $side) {
            $before = CommandInput::quantity($this->hullBefore);
            $revision = $this->conditionRevision;
            if (null === $before || !is_int($revision) || $revision < 0 || $revision > 4_294_967_295) {
                return null;
            }
            $expected[] = 'hullBefore';
            $expected[] = 'conditionRevision';
            $order['hullBefore'] = $before;
            $order['conditionRevision'] = $revision;
        }
        sort($expected);
        sort($keys);
        if ($keys !== $expected || (in_array($side, ['cast', 'haul'], true) && ('fresh-fish' !== $commodity || 1 !== $units))) {
            return null;
        }
        if ('refit' === $side && (1 !== $units || !Refits::known($commodity))) {
            return null;
        }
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
