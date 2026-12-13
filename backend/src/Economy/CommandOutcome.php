<?php

declare(strict_types=1);

namespace App\Economy;

use App\Captain\CaptainState;

/** What the runner returns: the captain after the command (or unchanged), and the receipt or the refusal. */
final class CommandOutcome
{
    /** @param array<string, mixed>|null $receipt */
    public function __construct(
        public readonly CaptainState $state,
        public readonly ?Rejection $rejection = null,
        public readonly ?array $receipt = null,
        public readonly bool $replayed = false,
        public readonly bool $created = false,
    ) {
    }
}
