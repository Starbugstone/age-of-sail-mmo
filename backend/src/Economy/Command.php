<?php

declare(strict_types=1);

namespace App\Economy;

use App\Captain\CaptainCatalog;
use App\Captain\CaptainState;

/**
 * A captain command run by CaptainCommandRunner under the captain row lock. decide() is pure:
 * no I/O, no clock, no randomness beyond its arguments, so the same inputs give the same answer
 * in PHPUnit and on the server.
 */
interface Command
{
    /** Stored in action_receipt.command and used in the request hash: "create", "trade", "transfer", "yard"... */
    public function name(): string;

    /**
     * @param string|null $berth settlement id where the captain is moored (CaptainLocation), null at sea
     * @param int         $nowMs server UTC time in milliseconds
     */
    public function decide(CaptainState $state, ?string $berth, CaptainCatalog $catalog, int $nowMs): Rejection|Effects;
}
