<?php

declare(strict_types=1);

namespace App\Http;

use App\Captain\CaptainRefusal;
use App\Captain\CaptainStore;
use App\Movement\MovementException;
use Symfony\Component\HttpFoundation\Request;

/**
 * The captain a game tab sails (docs/captains.md#tabs). One account may sail several captains at
 * once, one per tab: each tab names its captain in the X-Maestrale-Captain header of its movement,
 * wardrobe, inventory and market requests. The header only selects among the signed-in account's own captains; the
 * account still comes from the session. Without the header a request acts on the default captain.
 */
final class CaptainPin
{
    public const HEADER = 'X-Maestrale-Captain';
    /** What a guest tab sends in the header. */
    private const GUEST = 'guest';

    public function __construct(private readonly CaptainStore $store)
    {
    }

    /**
     * The pinned captain's id, or null when the request names none.
     *
     * @throws CaptainRefusal    captain_unknown when the header names no captain of this account
     * @throws MovementException guest_signed_in when a guest tab is still open after a sign-in from another tab
     */
    public function fromRequest(Request $request, int $userId): ?int
    {
        $value = $request->headers->get(self::HEADER);
        if (null === $value || '' === $value) {
            return null;
        }
        if (self::GUEST === $value) {
            throw MovementException::of('guest_signed_in');
        }
        if (1 !== preg_match('/^[1-9][0-9]{0,9}$/D', $value) || !$this->store->owns((int) $value, $userId)) {
            throw new CaptainRefusal('captain_unknown', 'This tab sails a captain the account does not have. Reload the game.');
        }

        return (int) $value;
    }

    /**
     * The captain a request acts for: the pinned one, else the account's active one, else null.
     *
     * @throws CaptainRefusal
     */
    public function current(Request $request, int $userId): ?int
    {
        return $this->fromRequest($request, $userId) ?? $this->store->activeId($userId);
    }

    /** @throws CaptainRefusal also no_captain, for an account that has none yet */
    public function required(Request $request, int $userId): int
    {
        return $this->current($request, $userId) ?? throw new CaptainRefusal('no_captain', 'Commission a captain first.');
    }
}
