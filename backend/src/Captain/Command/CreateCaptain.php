<?php

declare(strict_types=1);

namespace App\Captain\Command;

use App\Captain\BerthClaim;
use App\Captain\CaptainCatalog;
use App\Captain\CaptainState;
use App\Economy\Command;
use App\Economy\Effects;
use App\Economy\ItemGrant;
use App\Economy\LedgerLine;

/**
 * Commissions a captain from server constants only: the starting purse from lab-trade.json, the
 * starter hull, the region spawn. Runs once per captain (receipt "server:create").
 */
final class CreateCaptain implements Command
{
    public const KEY = 'server:create';
    public const COUNTERPARTY = 'grant:start';

    public function name(): string
    {
        return 'create';
    }

    public function decide(CaptainState $state, ?string $berth, CaptainCatalog $catalog, int $nowMs): Effects
    {
        $grant = $catalog->startingPurseMinor();
        $hull = $catalog->starterHull();

        return new Effects(
            purseDeltaMinor: $grant,
            itemsAdded: $state->owns($hull) ? [] : [new ItemGrant($hull, 0)],
            activeHull: $hull,
            berth: BerthClaim::atSpawn($nowMs),
            receipt: ['startingPurseMinor' => $grant, 'activeHull' => $hull],
            ledger: $grant > 0 ? [LedgerLine::silver($grant, self::COUNTERPARTY)] : [],
        );
    }
}
