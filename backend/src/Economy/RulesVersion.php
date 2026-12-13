<?php

declare(strict_types=1);

namespace App\Economy;

use App\Captain\CaptainCatalog;

/**
 * Compares the client's X-Rules-Version header with the server's rules version. A client built
 * from other shared data must reload before it sends commands (409 rules_changed).
 */
final class RulesVersion
{
    public const HEADER = 'X-Rules-Version';

    public function __construct(private readonly CaptainCatalog $catalog)
    {
    }

    public function current(): string
    {
        return $this->catalog->rulesVersion();
    }

    /** A missing header passes, so tools and older clients can still read; a different value does not. */
    public function check(?string $clientVersion): ?Rejection
    {
        if (null === $clientVersion || '' === $clientVersion || hash_equals($this->current(), $clientVersion)) {
            return null;
        }

        return new Rejection('rules_changed', 'A new version of the game is ready. Reload to continue.', 409, ['rulesVersion' => $this->current()]);
    }
}
