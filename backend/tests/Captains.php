<?php

declare(strict_types=1);

namespace App\Tests;

use App\Captain\BerthClaim;
use App\Captain\CaptainCatalog;
use App\Captain\CaptainState;

/** Test values for the captain domain, read from the real shared data. */
final class Captains
{
    public const LOOK = ['skin' => 'Honey', 'hair' => 'Chestnut', 'coat' => 'Admiralty', 'sash' => 'Scarlet', 'hat' => true, 'beard' => true, 'queue' => true];

    public static function catalog(): CaptainCatalog
    {
        return new CaptainCatalog(\dirname(__DIR__).'/../shared/data');
    }

    /**
     * @param array<string, int> $hold
     * @param array<string, int> $entrepot
     * @param array<string, int> $items
     */
    public static function state(
        int $purseMinor = 30000,
        array $hold = [],
        array $entrepot = [],
        array $items = ['hero-merchant' => 0],
        ?BerthClaim $berth = null,
        int $revision = 1,
    ): CaptainState {
        return new CaptainState(
            id: 7,
            userId: 3,
            name: 'Grace O Malley',
            createdAt: new \DateTimeImmutable('2026-12-13 10:00:00 UTC'),
            revision: $revision,
            purseMinor: $purseMinor,
            activeHull: 'hero-merchant',
            look: self::LOOK,
            guideEnabled: true,
            guideOilUnits: 0,
            guideStoredOilUnits: 0,
            guideProfitMinor: 0,
            items: $items,
            hold: $hold,
            entrepot: $entrepot,
            berth: $berth ?? new BerthClaim(null, BerthClaim::SPAWN, 1_000_000),
        );
    }
}
