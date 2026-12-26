<?php

declare(strict_types=1);

namespace App\Account;

use Doctrine\DBAL\Connection;

/**
 * Deletes everything an account has done in the game, so the player starts again like a new one
 * (docs/captains.md#starting-over). Runs inside the caller's transaction, which already holds the
 * user_account row lock: no captain can be created meanwhile.
 *
 * Tables that hang on a captain or its ship go with them (ON DELETE CASCADE). Tables that hang on
 * the account itself are listed here, so a new one must be added to PROGRESS or KEPT:
 * ProgressResetTest compares both lists with the schema.
 */
final class ProgressReset
{
    /** Account column by table, in the global lock order (backend/README.md#lock-order). */
    public const PROGRESS = [
        'fleet_standing' => 'user_id',
        'fleet_bank' => 'user_id',
        'captain' => 'user_id',
        // A ship from before its account had a captain has no captain to cascade from.
        'movement_actor' => 'user_id',
        'town_crisis_help' => 'user_id',
        'fleet_bank_entry' => 'user_id',
        'market_book_entry' => 'account_id',
        'outpost_sighting' => 'account_id',
        'player_presence' => 'user_id',
    ];

    /** Tables that point at an account and are not game progress. */
    public const KEPT = ['audit_event', 'email_token', 'game_setting'];

    public function __construct(private readonly Connection $db)
    {
    }

    /** @return list<string> the names of the captains that were deleted, oldest first */
    public function erase(int $userId): array
    {
        if (!$this->db->isTransactionActive()) {
            throw new \LogicException('A reset and its audit row must commit together.');
        }
        $names = [];
        foreach (self::PROGRESS as $table => $column) {
            if ('captain' === $table) {
                // Every captain, by id, before anything below them: a running command finishes first.
                $this->db->fetchFirstColumn('SELECT id FROM captain WHERE user_id = ? ORDER BY id FOR UPDATE', [$userId]);
                $names = $this->db->fetchFirstColumn('SELECT COALESCE(c.name, u.display_name) FROM captain c JOIN user_account u ON u.id = c.user_id WHERE c.user_id = ? ORDER BY c.id', [$userId]);
            }
            $this->db->delete($table, [$column => $userId]);
        }

        return array_map('strval', $names);
    }
}
