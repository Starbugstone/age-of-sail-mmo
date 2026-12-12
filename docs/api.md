# API and data model (proposal)

There are no live game endpoints in the [single-player demo](gameplay-demo.md). Start M0 with a guest session and a server-created character. Restore from the server on reconnect. Client checkpoint files, lab hooks and override parameters have no role in this protocol.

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

## Suggested relational tables

- account, character, ship, cargo_item, commodity, port, scene, route, discovery, resource_node.
- wallet, market_stock (unique port/commodity), trade_ledger, action_receipt (unique actor/idempotency key and request hash), world_event.
- movement_plan (actor, scene, revision, accepted start/end, route/path, speed), presence_lease (actor, controlling session epoch, expiry, last heartbeat), movement_cell (scene, cell, actor, revision), chat_message, chat_inbox (unique recipient/sequence, message ID, scene/session epoch, retention), chat_sequence, player_block, chat_report.

Use FK constraints, integer units/currency, UTC server timestamps, index active leases by scene/expiry and coverage by scene/cell; index recipient/sequence for chat. Keep durable state separate from ephemeral presence, and maintain atomic movement/lease/transition consistency. SQL schema and lock ordering must be reviewed before coding; avoid orphaned rows, unbounded logs and trusting frontend or route definitions from the client. The design is not a final migration.

Potential future encounter endpoints and tables are described in [PvE](pve.md); do not add them to M0/M1/M2 merely to anticipate combat.
