<?php

declare(strict_types=1);

namespace App\Captain\Command;

use App\Captain\BerthClaim;
use App\Captain\BerthRule;
use App\Captain\CaptainCatalog;
use App\Captain\CaptainState;
use App\Economy\Command;
use App\Economy\Effects;
use App\Economy\Rejection;

/** INTERIM: the client's claim that the ship reached a harbour (BerthRule). */
final class Dock implements Command
{
    public function __construct(public readonly string $settlementId)
    {
    }

    public function name(): string
    {
        return 'dock';
    }

    public function decide(CaptainState $state, ?string $berth, CaptainCatalog $catalog, int $nowMs): Rejection|Effects
    {
        return BerthRule::dock($state->berth ?? BerthClaim::atSpawn($nowMs), $this->settlementId, $catalog, $nowMs);
    }
}
