<?php

declare(strict_types=1);

namespace App\Captain\Command;

use App\Captain\CaptainCatalog;
use App\Captain\CaptainState;
use App\Economy\Command;
use App\Economy\Effects;

/** Stores a look already validated by LookInput. No value at stake: no receipt, no ledger. */
final class SetLook implements Command
{
    /** @param array<string, string|bool> $look */
    public function __construct(private readonly array $look)
    {
    }

    public function name(): string
    {
        return 'look';
    }

    public function decide(CaptainState $state, CaptainCatalog $catalog, int $nowMs): Effects
    {
        $look = $this->look;
        if (isset($state->look['female'])) {
            $look['female'] ??= $state->look['female'];
        }

        return $look === $state->look ? new Effects() : new Effects(look: $look);
    }
}
