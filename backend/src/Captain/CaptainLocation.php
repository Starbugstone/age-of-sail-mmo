<?php

declare(strict_types=1);

namespace App\Captain;

/**
 * Where a captain is moored, for economy rules. The seam agreed with the server movement work:
 * the services.yaml alias picks the implementation (ClaimedBerthLocation until movement lands).
 *
 * Contract for every implementation:
 * - dockedSettlement() is called inside the caller's transaction, after the caller locked the
 *   captain row (SELECT ... FROM captain WHERE user_id = ? FOR UPDATE), and must use a locking
 *   read of its own location row.
 * - Any dock or undock transition locks the captain row first (SELECT id FROM captain WHERE
 *   user_id = ? FOR UPDATE), then its own rows. A trade and an undock therefore serialise, and
 *   an undock cannot commit between the dock check and the trade. A user without a captain row
 *   cannot trade, so a transition may skip the lock when no captain row exists.
 */
interface CaptainLocation
{
    /** Settlement id where the captain is moored, or null at sea or without a captain. */
    public function dockedSettlement(int $userId): ?string;
}
