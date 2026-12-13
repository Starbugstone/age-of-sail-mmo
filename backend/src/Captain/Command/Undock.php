<?php

declare(strict_types=1);

namespace App\Captain\Command;

use App\Captain\BerthClaim;
use App\Captain\BerthRule;
use App\Captain\CaptainCatalog;
use App\Captain\CaptainState;
use App\Economy\Command;
use App\Economy\Effects;

/** INTERIM: the ship left the harbour; the passage clock starts now. */
final class Undock implements Command
{
    public function name(): string
    {
        return 'undock';
    }

    public function decide(CaptainState $state, ?string $berth, CaptainCatalog $catalog, int $nowMs): Effects
    {
        return BerthRule::undock($state->berth ?? BerthClaim::atSpawn($nowMs), $nowMs);
    }
}
