# Backend stack, admin world view and movement sync

Server-authoritative surfaces: the Symfony API (`backend/`), the admin world view and the
movement-sync protocol (`docs/movement-sync.md`). Not SwiftShader-bound; HTTP and PHPUnit only,
except the `?mp=1` lab check.

## Own stack with port overrides

Several stacks share this machine (on 2026-12-13: `aos-backend` on 8610/3317, `aos-sync` on
8620–8623, others on 8650+). Ports 7979–8478 are Windows-reserved. Pick a free block of 8600+
(`ss -ltnH | grep ':86'`) and keep one project name for every command:

```sh
export COMPOSE_PROJECT_NAME=aos-verify API_PORT=8630 MAILPIT_PORT=8632 DB_PORT=8633 ADMINER_PORT=8631
make up            # db, php, mailpit. On a fresh database this exits 2: "container ...-php-1 is unhealthy"
make migrate       # /api/health answers 503 until the user_account table exists; then the container turns healthy
curl -s http://127.0.0.1:$API_PORT/api/health            # {"status":"ok"}
make backend-check # composer validate, php-cs-fixer, PHPStan, Symfony lints, PHPUnit (the CI gate, about 20 s)
```

Accounts without a prompt: `app:user:create` reads `AOS_PASSWORD` from the environment
(`make admin` asks for it interactively):

```sh
docker compose -f .docker/compose.yaml --env-file .docker/.env exec -T -u app -e AOS_PASSWORD=verify-local-only-pass \
  php bin/console app:user:create verify-admin@example.test "Verify Admin" --admin
```

Stop with `$S/down.sh` (same `COMPOSE_PROJECT_NAME`; it keeps the database volume). Never touch
another project's containers; `docker exec` into them is also off limits unless that project is
yours.

## Movement API by curl

Sign in with a cookie jar, then send JSON with an `Origin` equal to the API origin (the same-origin
guard refuses cross-origin JSON POSTs):

```sh
B=http://127.0.0.1:$API_PORT; J=$(mktemp)
post() { curl -s -b $J -c $J -H 'Content-Type: application/json' -H "Origin: $B" -w ' [%{http_code}]\n' -X POST "$B$1" -d "$2"; }
post /api/v1/auth/login '{"email":"verify-admin@example.test","password":"verify-local-only-pass"}'
post /api/v1/movement/join '{"sceneId":"sea:lab-region","hullId":"hero-merchant"}'
post /api/v1/movement/intent '{"epoch":1,"seq":1,"headingDeg":90,"sails":"full","rowing":false}'
post /api/v1/movement/sync '{"epoch":1}'
post /api/v1/movement/leave '{"epoch":1}'
```

| Step | Expected (measured 2026-12-13, fresh database) |
| --- | --- |
| join | 200, `epoch` 1, `nextPollMs` 3000, plan at spawn (0, −1470), `end` "open" |
| intent seq 1 | 200 `accepted`, plan `rev` 2 with turn legs (`s` 1.35) |
| same seq again | 200 `stale`, plan unchanged |
| `headingDeg` 400 / `epoch` 0 | 422 `validation_failed` with `fields` |
| leave, then sync | 200 `{serverTimeMs}`, then 409 `lease_expired` |
| join without a session | 401 `unauthenticated` |

The epoch counts joins per captain over the database's life: a second run starts at the next
epoch, so read it from the join answer.

## Admin world view

Signed in as an admin (same jar): `GET /admin/world` (page, 200), `/admin/world/map.json`,
`/admin/world/players.json` (client-reported presence) and `/admin/world/ships.json` (live movement
leases with their plans; the joined captain appears with `userId`, `name`, `hullId`, `plan`).
Signed out, each answers 302 to `/login`. `make simulate` (`SECONDS`, `PLAYERS`) sails presence
test captains for the page. Look at the page in a browser at `http://127.0.0.1:$API_PORT/admin/world`.
PHPUnit: `backend/tests/Functional/AdminWorldShipsTest.php` and `backend/tests/Unit/Movement/`.

## Two-captain headless harness (`tools/sync`)

Host Node 24, no browser. Reports go to git-ignored `frontend/lab-captures/sync-reports/`.

```sh
node --test "tools/sync/*.test.mjs"                       # 22 tests, no server
node tools/sync/trial.mjs two --base http://127.0.0.1:$API_PORT --compose-project $COMPOSE_PROJECT_NAME
node tools/sync/trial.mjs load --captains 2 --seconds 120 --base http://127.0.0.1:$API_PORT --compose-project $COMPOSE_PROJECT_NAME
```

Both defaults (`--base http://127.0.0.1:8620`, `--compose-project aos-sync`) point at another
agent's stack: always pass your own. `two` takes about 3 min, prints 30 PASS lines (join, rosters,
five intents, stale seq, superseded takeover, lease expiry, frozen-pose re-join, leave, ordering)
and exits 1 on any failure; its error summary lists the expected 409s and the two
`invalid_credentials` logins that create the accounts on a first run. Numbers from the local stack
are not hosting capacity.

## Shared sea in the lab (`?mp=1`)

The lab proxies `/api` only when its container was created with `AOS_API_URL`:

```sh
AOS_API_URL=http://host.docker.internal:$API_PORT COMPOSE_PROJECT_NAME=aos-verify LAB_PORT=5193 $S/lab-up.sh --recreate
curl -s http://127.0.0.1:5193/api/health   # {"status":"ok"} through the proxy
```

A plain `lab-up.sh` keeps an existing container (and its proxy setting): recreate to change it.
Sign in through the proxy, switch the URL to `mp=1`, and let `RELOAD=1` reload into the shared sea
(a page opened with `mp=1` and no session gets a 401, which `lab-eval.sh` reports as a console error):

```sh
RELOAD=1 SHOT=mp $S/lab-eval.sh 'quality=low' '
if (new URLSearchParams(location.search).get("mp") !== "1") {
  const r = await fetch("/api/v1/auth/login", { method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email: "verify-admin@example.test", password: "verify-local-only-pass" }) });
  history.replaceState(null, "", "/?mp=1&quality=low"); return { login: r.status };
}
const m = () => window.__aosMultiplayer?.inspect();
for (let i = 0; i < 120 && !m()?.ownPlan; i++) await new Promise((r) => setTimeout(r, 500));
await new Promise((r) => setTimeout(r, 8000));
const x = m(); return { state: x.state, badge: x.badge, epoch: x.epoch, ownPlan: x.ownPlan,
  correctionM: x.correctionM, lastError: x.lastError, remotes: x.remotes.map((r) => r.name) };'
```

Measured 2026-12-13: `state` "live", badge "Live" (HUD pill "Shared sea · Live"), `ownPlan`
with `end` "open", `lastError` null. Run `trial.mjs load --captains 2 --seconds 120` in the
background first and `remotes` lists "Trial Captain 01" and "Trial Captain 02". `correctionM`
(25–111 m at SwiftShader frame rates) is not yet a pass/fail number. One browser context shares one
cookie, so `TABS=2` is one captain in two tabs (the older tab gets `superseded`), not two captains.

Hooks: `window.__aosMultiplayer.inspect()` (`apps/ocean-lab/src/multiplayer/index.ts`:
`state`, `badge`, `epoch`, `serverNowMs`, `ownPlan`, `correctionM`, `lastOrder`, `lastError`,
`remotes[]` with `actorId`, `kind` ("captain" or "guest"), `name`, `hullId`, `x`, `z`,
`headingDeg`, `speedMs`, `opacity`, `visible`, `label` (spoken form, "Guest 4821 (guest)") and
`nameplate` (`{text, tag, opacity}` or null when none is drawn), plus `guestVoyageEnded`). It is not part of `control.inspect()`. Units: `unit.sh multiplayer net-sync`.

## Guests and nameplates

A guest voyage starts with `POST /api/v1/auth/guest` and an empty JSON body (`{}`); the answer is
201 `{"guest":{"label":"Guest 4821"}}` (200 for a session that already holds one), 403
`guest_play_closed` while the switch at `/admin/settings` is off, 503 `guest_capacity` at the cap.
The guest then uses the same movement routes as a captain. The online build joins on its own for a
signed-in captain or a guest (`?mp=0` opts a tab out); the lab keeps `?mp=1`.

Two browsers, one captain and one guest, each reading the other's nameplate:
`frontend/e2e/online.spec.ts` ("a captain and a guest see each other ...", `make journeys-online`).
Closing guest play at `/admin/settings` ends a guest's voyage within one sync (badge "Guest voyage
ended", `guestVoyageEnded` set); `/admin/world` tags guests and offers "Remove ship".

**Pending:** a bound on `correctionM`.
