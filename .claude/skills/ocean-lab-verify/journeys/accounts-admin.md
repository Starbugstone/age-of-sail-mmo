# Journey: account pages and the admin console

The front door, registration, commissioning, guests and the game's own sign-in are in the
[online journeys](backend-movement.md#online-build-journeys). The admin world view and weather map are in
[backend and movement](backend-movement.md#admin-world-view). This page covers the rest of the server-rendered
pages: `/account`, the forgotten password and `/admin`.

**Run:** `$S/web-tour.sh` against [your own stack](backend-movement.md#own-stack-with-port-overrides) (started
and migrated as there; no lab). The browser comes from the npm packages: on a fresh worktree run `docker compose
-f .docker/compose.yaml --env-file .docker/.env run --rm --no-deps game npm ci` once with the same project name.
The script stops before it changes anything when they are missing, when the containers belong to another
checkout or when Docker points at another machine. It creates one administrator and one player with random
names, drives both in a headless browser, prints one line per check and deletes both accounts at the end, also
after Ctrl-C. An account that could not be deleted is an error. `SHOT=1` saves a picture of each step in
`lab-captures/web-tour/`.

| Check | Expected |
| --- | --- |
| Change password at `/account/password` | A wrong current password is refused beside its field. The right one says "Password changed. Every other session was signed out.": this browser stays signed in and the second is sent to `/login`. The old password no longer works. |
| **Sign out on all devices** | Both browsers are at `/login`, with "You are signed out on all devices." |
| **Forgot your password?** | "Check your inbox", an email in Mailpit, a refused five-letter password, then "Password changed". The same link again says "Link expired" (410). |
| `/admin` | 403 for a player. The administrator opens all eight pages: Overview, World view, NPC fleet, Town markets, Weather, Players, Logs, Settings. |
| Players: find, **Save captain limit** 1 | The player commissions one captain, then reads "You have reached your limit of 1 captain." |
| **Suspend** with a reason, **Lift suspension** | The player is signed out at once and the next sign-in says "This account is suspended." It works again after the suspension is lifted. |
| **All events for this player** | The log lists `admin.suspend` and `admin.unsuspend`. |
| **Delete account** | Refused with another email address typed, done with the player's own, and the player is signed out. |

**Unit side** (`make backend-check` runs them all): `AccountDashboardTest`, `PasswordResetTest`, `AdminTest`, `CaptainsTest`
(captain limit, **Make default**, details) and `AdminTradeTest` (town stock and prices, creating, moving and deleting a merchant).

**Not in the tour:** saving a town's stock or a merchant, the guest-play switch (an online journey has it), confirming
an email for a player, granting the administrator role, and the "Your session has ended" window in the
game (`apps/ocean-lab/src/account/SessionExpired.vue`).
