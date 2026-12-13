# API and data model

The [accounts](#accounts) and the [interim presence report](#interim-presence-reports) are implemented in `backend/`. The rest of this page is a proposal. There are no live game endpoints in the [single-player demo](gameplay-demo.md). Accounts use email and password since the [2026-12-13 decision](decisions.md#2026-12-13--accounts-admin-panel-and-deployment); the first game endpoints will add a server-created character to the account. Restore from the server on reconnect. Client checkpoint files, lab hooks and override parameters have no role in this protocol.

For a voyage planned in port, the client can retain a pending destination. Submit the movement intent only after the server confirms the undock transition. Bind it to the new scene epoch, controlling session and current revision. On a lost response, retry the same transition idempotently or resynchronise before sending the intent. A rejected transition leaves the character docked. Exercise both orderings in the [two-browser trial](presence.md#first-two-browser-trial).

Version /api/v1; HTTPS; authenticated, server-derived character identity. Use DTO validation, bounded lists, structured errors, request IDs, idempotency for mutating business commands, and optimistic revisions where useful. Avoid client timestamps for authoritative state. Example endpoint names are provisional.

| Method | Path | Purpose |
| --- | --- | --- |
| POST | /auth/session | Establish authenticated controlling session |
| GET | /me | Persistent ship, player, cargo, current state |
| POST | /presence/sync | Heartbeat (throttled), nearby snapshot, chat inbox, current own plan and server time |
| POST | /movement/intent | Destination or heading; return accepted server-timed segment |
| POST | /scene/transition | Server-validated dock, leave town or area entry |
| POST | /chat/messages | Send nearby text, return accepted message ID |
| GET | /ports/{id}/market | Authorized market view/last-known data |
| POST | /trades | Buy/sell at dock; quantity, commodity, side, max cost/min proceeds, idempotency key |
| POST | /gather | Validate resource, location, cooldown/tool and award |
| POST | /ships/upgrade | Validate location, funds, recipe; atomic update |
| POST | /auth/logout | Revoke presence and session |

Example sync response (illustrative; JSON timestamps in UTC or integer milliseconds, choose one consistently):

```json
{
  "serverTimeMs": 1796652000000,
  "sceneId": "port:athens",
  "sceneEpoch": 8,
  "self": {"actorId":"self","revision":12,"leaseUntilMs":1796652035000},
  "nearby": [{"actorId":"p42","name":"Captain Ada","model":"sailor-02","revision":7,"startMs":1796651999500,"endMs":1796652003500,"path":[[10,12],[18,12]],"leaseUntilMs":1796652030000}],
  "chat":{"nextCursor":19,"messages":[{"id":"m-19","sender":"Captain Ada","text":"Anyone sailing to Genoa?","sentAtMs":1796651999900}]},
  "nextPollMs":2000
}
```

nearby is a full authoritative bounded roster for this interest scope at serverTimeMs; the client ignores old session/scene responses. For simplicity use one poll in flight, with random jitter and backoff. Commands can be independent and arrive out of order: sequence/revision guards and transaction locks prevent rewinds; the server returns current authoritative state on conflict.

## Implemented endpoints

All bodies are JSON. Errors share one shape: `{"error": {"code": "...", "message": "...", "fields": {...}}}`, where `fields` maps an input to its problem on a 422. Responses under `/api` are `Cache-Control: no-store`.

Authentication is a session cookie (`AOSSESSID`, `HttpOnly`, `SameSite=Lax`) shared with the account pages. A state-changing request must send `Content-Type: application/json` and, if the browser adds `Origin` or `Sec-Fetch-Site`, come from the same origin; otherwise it gets 415 `json_required` or 403 `cross_origin`. A request without a session gets 401 `unauthenticated`.

| Method | Path | Answer |
| --- | --- | --- |
| GET | `/api/health` | 200 `{"status":"ok"}` with `X-Release-Id` once deployed, or 503 `{"status":"unavailable"}`. The [deployment](deployment.md) contract: keep the body exact. |
| POST | `/api/v1/auth/register` | `{email, displayName, password}` → 202 `verification_sent` |
| POST | `/api/v1/auth/login` | `{email, password}` → 200 `{"user": {...}}` and the session cookie |
| POST | `/api/v1/auth/logout` | 204; also removes the player from the world view |
| POST | `/api/v1/auth/verification/resend` | `{email}` → 202 `accepted` |
| POST | `/api/v1/auth/password-reset` | `{email}` → 202 `accepted` |
| POST | `/api/v1/auth/password-reset/confirm` | `{token, password}` → 200 `password_changed` |
| GET | `/api/v1/me` | `{"user": {id, email, displayName, emailVerified, admin, createdAt}}` |
| POST | `/api/v1/presence/sync` | See [interim presence reports](#interim-presence-reports) |

The links in emails open the account pages (`/verify-email`, `/reset-password`), not the API.

### Accounts

- **Sign-up** answers 202 whether or not the address is registered, so the API never confirms that an address has an account. A registered owner receives an email instead. A taken captain name is 409 `display_name_taken`; invalid input is 422 `invalid_input`.
- **Sign-in** errors: 401 `invalid_credentials`, 403 `email_not_verified`, 403 `account_suspended` (checked before the password), 429 `too_many_attempts` (5 a minute per address and IP).
- **Resend and reset requests** always answer 202. A bad or expired reset token is 409 `invalid_token`. A reset also confirms the address and ends every other session of the account.
- Other limits answer 429 `rate_limited` with `Retry-After`.

Rules, token lifetimes and session handling: [backend README](../backend/README.md#accounts).

### Interim presence reports

Request: `{"sceneId": "sea:lab-region", "x": 1520.5, "z": -830.2, "headingDeg": 74, "speedKn": 6.5}`. `x` and `z` are world metres at sea, or town metres for `port:velastra` and `port:torre-grigia`. `speedKn` is optional.

```json
{"outcome": "stored", "serverTimeMs": 1796652000000, "leaseUntilMs": 1796652035000, "nextPollMs": 3000}
```

`outcome` is `stored`, `throttled` (less than 3 s since the last stored report; nothing written) or `rejected_jump` (the move is faster than the scene allows; the last plausible position is kept). An unknown scene is 422 `scene_unknown`; a position outside the chart or port area is 422 `position_out_of_bounds`.

**This is not the protocol described above.** The client reports its own position and the server only bounds it. It feeds the admin world view and nothing else: no gameplay rule, trade or docking check may read it. The `/presence/sync` row of the proposal, with movement plans, nearby players and chat, replaces it. Details: [backend README](../backend/README.md#presence-and-the-world-view).

## Suggested relational tables

- account, character, ship, cargo_item, commodity, port, scene, route, discovery, resource_node.
- wallet, market_stock (unique port/commodity), trade_ledger, action_receipt (unique actor/idempotency key and request hash), world_event.
- movement_plan (actor, scene, revision, accepted start/end, route/path, speed), presence_lease (actor, controlling session epoch, expiry, last heartbeat), movement_cell (scene, cell, actor, revision), chat_message, chat_inbox (unique recipient/sequence, message ID, scene/session epoch, retention), chat_sequence, player_block, chat_report.

Use FK constraints, integer units/currency, UTC server timestamps, index active leases by scene/expiry and coverage by scene/cell; index recipient/sequence for chat. Keep durable state separate from ephemeral presence, and maintain atomic movement/lease/transition consistency. SQL schema and lock ordering must be reviewed before coding; avoid orphaned rows, unbounded logs and trusting frontend or route definitions from the client. The design is not a final migration.

Potential future encounter endpoints and tables are described in [PvE](pve.md); do not add them to M0/M1/M2 merely to anticipate combat.
