<?php

declare(strict_types=1);

namespace App\Captain;

use Doctrine\DBAL\Connection;

/**
 * INTERIM CaptainLocation: the client's dock claim, accepted only within the passage-time bound
 * (BerthRule, docs/decisions.md 2026-12-13). Never reads presence reports.
 */
final class ClaimedBerthLocation implements CaptainLocation
{
    public function __construct(private readonly Connection $db)
    {
    }

    public function dockedSettlement(int $userId): ?string
    {
        $docked = $this->db->fetchOne(
            'SELECT b.docked_at FROM captain_berth_claim b JOIN captain c ON c.id = b.captain_id WHERE c.user_id = ? FOR UPDATE',
            [$userId],
        );

        return \is_string($docked) ? $docked : null;
    }
}
