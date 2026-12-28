<?php

declare(strict_types=1);

namespace App\Audit;

/** Event names in the audit log. The prefix before the dot groups them in the admin filter. */
final class AuditType
{
    public const LOGIN_SUCCESS = 'auth.login';
    public const LOGIN_FAILURE = 'auth.login_failed';
    public const LOGIN_THROTTLED = 'auth.login_throttled';
    public const LOGOUT = 'auth.logout';
    public const REGISTERED = 'account.registered';
    public const REGISTER_EXISTING_EMAIL = 'account.register_existing_email';
    public const EMAIL_VERIFIED = 'account.email_verified';
    public const VERIFICATION_SENT = 'account.verification_sent';
    public const PASSWORD_RESET_REQUESTED = 'account.password_reset_requested';
    public const PASSWORD_RESET = 'account.password_reset';
    public const PASSWORD_CHANGED = 'account.password_changed';
    public const PASSWORD_CHANGE_FAILED = 'account.password_change_failed';
    public const SESSIONS_ENDED = 'account.sessions_ended';
    /** The player commissioned another captain. Context: captain name and home port. */
    public const CAPTAIN_COMMISSIONED = 'account.captain_commissioned';
    /** The player switched the captain they play. Context: captain name. */
    public const CAPTAIN_SWITCHED = 'account.captain_switched';
    /** The player chose whether the market moves feed names their captains. Context: hidden. */
    public const MARKET_NAME = 'account.market_name';
    public const NOTE_SALE = 'account.note_sale';
    public const ADMIN_SUSPEND = 'admin.suspend';
    public const ADMIN_UNSUSPEND = 'admin.unsuspend';
    public const ADMIN_GRANT = 'admin.grant_admin';
    public const ADMIN_REVOKE = 'admin.revoke_admin';
    public const ADMIN_FORCE_LOGOUT = 'admin.force_logout';
    public const ADMIN_VERIFY_EMAIL = 'admin.verify_email';
    public const ADMIN_SEND_RESET = 'admin.send_password_reset';
    public const ADMIN_DELETE = 'admin.delete_account';
    /** An administrator deleted an account's game progress. Context: how many captains, and their names. */
    public const ADMIN_RESET_PROGRESS = 'admin.reset_progress';
    /** A guest ship removed from the shared sea (App\Admin\GuestShipRemoval). */
    public const ADMIN_REMOVE_GUEST_SHIP = 'admin.remove_guest_ship';
    public const ADMIN_FLEET = 'admin.fleet';
    public const ADMIN_MARKET = 'admin.market';
    /** An administrator changed one account's captain limit. Context: old and new value ("default" for the global one). */
    public const ADMIN_CAPTAIN_LIMIT = 'admin.captain_limit';
    /** An administrator set a captain's silver or cargo. Context: captain, silver before and after, and each good changed. */
    public const ADMIN_CAPTAIN_STORES = 'admin.captain_stores';
    public const CLI_CREATE_USER = 'cli.create_user';
    public const CLI_SET_ADMIN = 'cli.set_admin';
    public const PRESENCE_REJECTED = 'presence.rejected_jump';
    /** An administrator turned guest play on or off. Context: old and new value. */
    public const SETTINGS_GUEST_PLAY = 'settings.guest_play';
    /** An administrator changed the global captain limit. Context: old and new value. */
    public const SETTINGS_CAPTAIN_LIMIT = 'settings.captain_limit';

    /** Prefixes offered in the admin log filter. */
    public const GROUPS = ['auth', 'account', 'admin', 'cli', 'presence', 'settings'];

    private function __construct()
    {
    }
}
