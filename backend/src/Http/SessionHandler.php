<?php

declare(strict_types=1);

namespace App\Http;

use Symfony\Component\HttpFoundation\Session\Storage\Handler\PdoSessionHandler;

/**
 * Sessions in MariaDB, written only when they change. PHP stamps an unchanged session on every
 * request, and for a sailing tab that stamp was the only write of a poll. The stamp is not needed:
 * `metadata_update_threshold` (framework.yaml) changes the stored session every two minutes of
 * use, and that write moves its expiry. An idle session still ends after `gc_maxlifetime`, at most
 * two minutes sooner than before.
 */
final class SessionHandler extends PdoSessionHandler
{
    public function updateTimestamp(#[\SensitiveParameter] string $sessionId, string $data): bool
    {
        // An empty session has no row to keep.
        return '' !== $data || $this->destroy($sessionId);
    }
}
