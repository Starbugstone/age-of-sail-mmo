<?php

declare(strict_types=1);

namespace App\Shipyard;

use App\Captain\CaptainCatalog;
use App\Captain\CaptainState;
use App\Economy\Effects;
use App\Economy\ItemGrant;
use App\Economy\LedgerLine;
use App\Market\MarketRefusal;

final class Refits
{
    public const SWEEPS = 1;
    public const CANVAS = 2;
    private const FLAGS = [
        'sweeps' => self::SWEEPS, 'canvas' => self::CANVAS,
        'gun-4-1' => 4, 'gun-6-1' => 8,
        'gun-4-2' => 16, 'gun-6-2' => 32,
        'gun-4-3' => 64, 'gun-6-3' => 128,
        'gun-4-4' => 256, 'gun-6-4' => 512,
    ];

    public function __construct(private readonly CaptainCatalog $catalog)
    {
    }

    public static function known(string $id): bool
    {
        return isset(self::FLAGS[$id]);
    }

    public static function of(?CaptainState $captain): int
    {
        return array_sum(array_intersect_key(self::FLAGS, $captain->items ?? []));
    }

    /** A ship's flags without her officers' bits: guns and fittings only. */
    public static function fitted(int $flags): int
    {
        return $flags & array_sum(self::FLAGS);
    }

    /** @return list<string> */
    public static function names(int $flags): array
    {
        return array_keys(array_filter(self::FLAGS, static fn (int $bit): bool => 0 !== ($flags & $bit)));
    }

    public static function gunPairs(int $flags): int
    {
        return count(self::names($flags & ~(self::SWEEPS | self::CANVAS)));
    }

    public static function fourPounders(int $pairs): int
    {
        $flags = 0;
        for ($station = 1; $station <= $pairs; ++$station) {
            $flags |= self::FLAGS['gun-4-'.$station];
        }

        return $flags;
    }

    /** What is aboard besides cargo: guns, and what the officers brought or made room for. */
    public function mass(?CaptainState $captain): int
    {
        return null === $captain ? 0 : $this->catalog->guns()->mass(array_keys($captain->items)) + $this->catalog->officers()->spaceKg($captain->company);
    }

    /**
     * How movement plans see a ship with this cargo. One that carries more than she has room for, such as
     * after a release that takes room away, sails as a full one: the page refuses a load above that.
     *
     * @return array{int,int} load in thousandths of the hull's capacity, and the flags of refits and officers
     */
    public function loadout(?CaptainState $captain, float $cargoKg, float $capacityKg): array
    {
        $permille = (int) round(1000 * min(1, max(0, $cargoKg + $this->mass($captain)) / $capacityKg));

        return [$permille, null === $captain ? 0 : self::of($captain) | $this->catalog->officers()->flags($captain->company, $permille)];
    }

    public function purchase(CaptainState $captain, string $port, string $item, int $total): Effects
    {
        if (!self::known($item)) {
            throw new MarketRefusal('unknown_refit', 'Unknown shipyard refit.', 422);
        }
        if ($captain->owns($item)) {
            throw new MarketRefusal('already_fitted', 'Already fitted. Refresh the shipyard.');
        }
        $this->catalog->guns()->check($captain->activeHull, array_keys($captain->items), $item);
        $price = $this->catalog->itemPrice($item);
        if (null === $price || $price <= 0 || $price !== $total) {
            throw new MarketRefusal('price_changed', 'Refit price changed. Reload the game for current prices.');
        }
        if ($captain->purseMinor < $price) {
            throw new MarketRefusal('insufficient_balance', 'Not enough silver for this refit.');
        }

        return new Effects(
            purseDeltaMinor: -$price,
            itemsAdded: [new ItemGrant($item, $price)],
            receipt: ['settlementId' => $port, 'itemId' => $item, 'total' => $price],
            ledger: [LedgerLine::silver(-$price, 'shipyard:'.$port)],
        );
    }
}
