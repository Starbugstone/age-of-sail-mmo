<?php

declare(strict_types=1);

namespace App\Captain\Command;

use App\Captain\CaptainCatalog;
use App\Captain\CaptainState;
use App\Economy\Command;
use App\Economy\Effects;

/** Shows or hides the trading guide. A preference: no receipt, no ledger. */
final class SetGuide implements Command
{
    public function __construct(private readonly bool $enabled)
    {
    }

    public function name(): string
    {
        return 'guide';
    }

    public function decide(CaptainState $state, ?string $berth, CaptainCatalog $catalog, int $nowMs): Effects
    {
        return $this->enabled === $state->guideEnabled ? new Effects() : new Effects(guideEnabled: $this->enabled);
    }
}
