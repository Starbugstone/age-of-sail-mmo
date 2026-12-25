# Backend stack, admin world view and movement sync

Server-authoritative surfaces: the Symfony API (`backend/`), the admin world view and the
movement-sync protocol (`docs/movement-sync.md`). Use HTTP and PHPUnit for the API, and a browser
for the admin map and shared sea.

## Own stack with port overrides

Several stacks share this machine (on 2026-12-13: `aos-backend` on 8610/3317, `aos-sync` on
8620–8623, others on 8650+). Ports 7979–8478 are Windows-reserved. Pick a free block of 8600+
(`ss -ltnH | grep ':86'`) and keep one project name for every command:

```sh
export COMPOSE_PROJECT_NAME=aos-verify API_PORT=8630 MAILPIT_PORT=8632 DB_PORT=8633 ADMINER_PORT=8631
make init          # writes .docker/.env; a fresh worktree has none and every command below reads it
docker compose -f .docker/compose.yaml --env-file .docker/.env up -d --build db php mailpit
# A fresh worktree has no backend/vendor/: install it once (git-ignored). Without it /api/health prints a
# PHP fatal with status 200, so the container still reports healthy.
docker compose -f .docker/compose.yaml --env-file .docker/.env exec -T -u app php composer install --no-interaction
# On an empty volume, migrate before waiting for a healthy PHP service.
make migrate       # /api/health answers 503 until the user_account table exists; then the container turns healthy
curl -s http://127.0.0.1:$API_PORT/api/health            # {"status":"ok"}
make backend-check # composer validate, php-cs-fixer, PHPStan, Symfony lints, the migration round trip, PHPUnit in four workers (the CI gate)
```

For some PHPUnit classes only, with the same project name and ports (plain `vendor/bin/phpunit` in this container
runs in the dev environment, where every functional test ends in an error about `framework.test`):

```sh
DC="docker compose -f .docker/compose.yaml --env-file .docker/.env"
$DC exec -T db sh /docker-entrypoint-initdb.d/01-test-db.sh      # lets the tests create their own databases
$DC exec -T -u app php sh tests/parallel.sh --filter 'AdminTest|CaptainsTest'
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
B=http://127.0.0.1:$API_PORT
J=$(mktemp)
post_movement_test() {
  curl -fsS -b "$J" -c "$J" -H 'Content-Type: application/json' -H "Origin: $B" "$B$1" -d "$2"
}
post_movement_test /api/v1/auth/login '{"email":"verify-admin@example.test","password":"verify-local-only-pass"}'
join=$(post_movement_test /api/v1/movement/join '{"sceneId":"sea:mediterranean","hullId":"hero-merchant"}')
epoch=$(printf '%s' "$join" | python3 -c 'import json,sys; print(int(json.load(sys.stdin)["epoch"]))')
intent=$(printf '{"epoch":%d,"seq":1,"headingDeg":90,"sails":"full","rowing":false}' "$epoch")
session=$(printf '{"epoch":%d}' "$epoch")
post_movement_test /api/v1/movement/intent "$intent"
post_movement_test /api/v1/movement/intent "$intent"
post_movement_test /api/v1/movement/sync "$session"
# Inspect the admin feeds below before leaving.
post_movement_test /api/v1/movement/leave "$session"
rm -f "$J"
```

| Step | Expected on a fresh database |
| --- | --- |
| join | 200, `epoch` 1, `nextPollMs` 3000, plan off Venice at (−232997, 827240), `end` "open" |
| intent seq 1 | 200 `accepted`, plan `rev` 2 for a new captain |
| same seq again | 200 `stale`, plan unchanged |
| `headingDeg` 400 / `epoch` 0 | 422 `validation_failed` with `fields` |
| leave, then sync | 200 `{serverTimeMs}`, then 409 `lease_expired` |
| join without a session | 401 `unauthenticated` |
| join while a long offline voyage still catches up | 202 `{catchingUp: true}`: poll join again |

The retired `sea:lab-region` returns 422 `scene_unknown`. Each join advances the captain's epoch,
so use the value in the latest response. `curl -f` stops at the first 4xx: to read the 409 and 422
rows, call `curl -sS -w ' %{http_code}\n'` without `-f`.

## Admin world view

Signed in as an admin (same jar): `GET /admin/world` (page, 200), `/admin/world/map.json`,
`/admin/world/players.json` (client-reported presence) and `/admin/world/ships.json` (live movement
leases with their plans; the joined captain appears with `userId`, `name`, `hullId`, `plan`).
Signed out, each answers 302 to `/login`. `make simulate` (`SECONDS`, `PLAYERS`) sails presence
test captains for the page. Look at the page in a browser at `http://127.0.0.1:$API_PORT/admin/world`.
PHPUnit: `backend/tests/Functional/AdminWorldShipsTest.php` and `backend/tests/Unit/Movement/`.

## Admin weather map

With the same admin account, open `/admin/weather`. Check the coastline, search for Venice,
select a station and read the details. Verify `/admin/weather/coast.json` and
`/admin/weather/points.json` return 200. Compare the selected location with its latitude,
longitude and state in `points[]`. A fresh database has no observations. Expect `missing`
with null data until a weather job writes snapshots. The local catalogue returned 743 points.
Venice was `port-venice`, 45.4300° N, 12.3400° E, `Europe/Rome`. A map refresh only rereads stored data.

## Two-captain headless harness (`tools/sync`)

Host Node 24, no browser. Reports go to git-ignored `frontend/lab-captures/sync-reports/`.

```sh
node --test "tools/sync/*.test.mjs"                       # 22 tests, no server
node tools/sync/trial.mjs two --base http://127.0.0.1:$API_PORT --compose-project $COMPOSE_PROJECT_NAME
node tools/sync/trial.mjs load --captains 2 --seconds 120 --base http://127.0.0.1:$API_PORT --compose-project $COMPOSE_PROJECT_NAME
```

Pass the base URL and Compose project for your own stack. `two` exercises join, the roster,
seven accepted intents, stale sequence numbers, takeover, lease expiry, rejoin and leave.
At 49e24bf all 33 checks passed. Expected HTTP 409 responses and the two initial
`invalid_credentials` logins that trigger account creation can appear in the report.

Check [away ships](../../../../docs/movement-sync.md#away-ships) after a lease expires or a captain
leaves. The other player still sees the ship with `away: true`, stopped at the last authorised
pose. The returning captain starts within 1 cm of that position. The older 30-check trial
at 0d66b20 expected the ship to vanish. Use the revised trial from 47789ad and investigate
any failing check. The local run measures correctness only.

## Shared sea in the game

Use the Mediterranean entry. A development server enables shared sailing via `?mp=1`.
The online build joins automatically and demo mode ignores the flag.

The lab proxies `/api` only when its container was created with `AOS_API_URL`:

```sh
export LAB_PORT=5193
AOS_API_URL=http://php $S/lab-up.sh --recreate
$S/doctor.sh
curl -fsS http://127.0.0.1:$LAB_PORT/api/health   # {"status":"ok"} through the proxy
```

A plain `lab-up.sh` keeps an existing container (and its proxy setting): recreate to change it.
Sign in through the proxy, switch the URL to `mp=1`, and let `RELOAD=1` reload into the shared sea
(a page opened with `mp=1` and no session gets a 401, which `lab-eval.sh` reports as a console error):

```sh
GAME=1 RELOAD=1 SHOT=mp $S/lab-eval.sh 'quality=low' '
if (new URLSearchParams(location.search).get("mp") !== "1") {
  const r = await fetch("/api/v1/auth/login", { method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email: "verify-admin@example.test", password: "verify-local-only-pass" }) });
  if (!r.ok) throw Error("Login failed " + r.status);
  history.replaceState(null, "", "/?mp=1&quality=low"); return { login: r.status };
}
const m = () => window.__aosMultiplayer?.inspect();
for (let i = 0; i < 120 && !m()?.ownPlan; i++) await new Promise((r) => setTimeout(r, 500));
await new Promise((r) => setTimeout(r, 8000));
const x = m();
if (!x?.ownPlan || x.state !== "live" || x.lastError) throw Error("No live plan");
return { state: x.state, badge: x.badge, epoch: x.epoch, ownPlan: x.ownPlan,
  correctionM: x.correctionM, lastError: x.lastError, remotes: x.remotes.map((r) => ({ name: r.name, away: r.away })) };'
```

Expect `state` "live", an `ownPlan` with epoch, revision and end reason, and no error.
Read the scene ID from the join response. On a compact display open the Sailing menu
to see the live `mp-status` badge. A name in `remotes` alone does not prove another ship sailing: captains of an earlier trial stay listed as
[away ships](../../../../docs/movement-sync.md#away-ships). To prove live ones, start the load command above on the same
stack, run the check while it lasts, and expect the load captains with `away` false. Do not treat correction distance measured on
SwiftShader as a performance threshold. One browser context shares one
cookie, so `TABS=2` is one captain in two tabs (the older tab gets `superseded`), not two captains.

Hooks: `window.__aosMultiplayer.inspect()` (`apps/ocean-lab/src/multiplayer/index.ts`:
`state`, `badge`, `epoch`, `serverNowMs`, `ownPlan`, `serverAt` (the server's place for this ship, world metres),
`correctionM`, `lastOrder`, `lastError`, `origin` (add it to a remote's `x` and `z` for world metres),
`remotes[]` with `actorId`, `kind` ("captain" or "guest"), `name`, `hullId`, `x`, `z`,
`headingDeg`, `speedMs`, `opacity`, `visible`, `label` (spoken form, "Guest 4821 (guest)") and
`away`, and `nameplate` (`{text, tag, away, opacity}` or null when none is drawn), plus `guestVoyageEnded`). It is not part of `control.inspect()`. Units: `unit.sh multiplayer net-sync`.

## Online build journeys

The real online game (front door, accounts, guests, shared quay markets) is the Playwright project
`online` (28 tests in 6 files: `online.spec.ts` 23, `online-outposts.spec.ts`, `online-commissions.spec.ts`, `journeys-bank.spec.ts`,
`journeys-market-book.spec.ts` and `journeys-market-notes.spec.ts`). `run.sh` cannot run it and it is not in `all`.
CI runs the nine tagged `@ci` in two halves: `E2E_ARGS="--grep @ci"`. Prepare the stack as in [own stack](#own-stack-with-port-overrides) (vendor installed,
migrated), then with the same variables plus a free `LAB_PORT`:

```sh
export COMPOSE_PROJECT_NAME=aos-verify LAB_PORT=5191 API_PORT=8630 ADMINER_PORT=8631 MAILPIT_PORT=8632 DB_PORT=8633
make journeys-online > "$LOG" 2>&1              # or E2E_ARGS="-g 'two captains'" for one test
```

`journeys-online` force-recreates this project's `ocean-lab` with `LAB_MODE=online` (Vite proxies
`/api` and the account pages to php), migrates, clears the rate limiter, seeds 15 test accounts with money and ships (`backend/tests/online-fleets.php`, removed again at the end) and runs the suite in the
e2e container, which reads confirmation emails from `MAILPIT_URL=http://mailpit:8025`. The lab
stays in online mode afterwards: stop it with `$S/down.sh` and the same `COMPOSE_PROJECT_NAME`
(keeps the database volume).

The signed-in journey (`-g 'register, confirm'`) covers product search, the hold, a refit and [a story whose answer
is lost](captain.md#a-story-an-officer-and-an-ornament). Use
`E2E_ARGS="-g 'inspect either captain'"` for read-only captain details from the account and
a shared berth, or `E2E_ARGS="-g 'sound preferences'"` for a new session and a second captain.
The nameplate journey should let the guest hail and follow the live captain even with
away ships at the same quay.

Other single tests worth knowing: `-g 'failed join'` (a guest on a phone, the server down and back),
`-g 'shares tribute'` (one captain's **Demand tribute** lowers the standing the other captain sees),
`-g 'tab is hidden'` (the chart drops a finished leg), `-g 'cannot be hailed'` (a ship on an offline voyage),
`-g 'pirate toll'` (60 silver paid from the purse) and `-g 'offered the new price'` (a guest's order meets a
changed price: the slip offers the new total, or says how many sacks can still be bought).

A lost connection and a background tab, each with a captain and a guest in two browsers:

- `-g 'left in the background'` (2 tests, two minutes hidden each, 3 to 4 minutes a test): the other browser keeps seeing the ship
  at sea with `away` false, and the epoch does not change.
- `-g 'after a lost connection'` (almost 7 minutes): both go offline for 55 s, past the 50 s lease. Each joins again with the next
  epoch within 1 m of where the server had it, and an oar order given while offline takes effect without a
  second key. A guest's ship waits 30 minutes after its lease ends.

`E2E_ARGS=journeys-bank` deposits, withdraws and retries lost replies once; `journeys-market-book`
docks at Antalya, sails to Konyaaltı and expects both ports' prices in the Town directory as seen in port; `journeys-market-notes` hands a note between two captains.

Failures seen when the suite runs slowly. Only the bank window is a bug in the game:

- `online-outposts` expects Fort Sant'Andrea to take 12 sacks of grain. Its store (`outpost_stock`) stays in
  the database, so a second run 2½ hours after the first sold only 6. It passed on a fresh database volume.
- `journeys-bank`, `journeys-market-notes` and the guest's solo market ended on "The town did not load. Check
  the connection and try again." The game gives a town 6 s (`LONGEST_MS` in `useVeil.ts`), and the dev server
  sends it as many hundreds of separate modules, which two software-rendered pages did not finish in time.
  Bank and the guest's market passed when run again; market notes failed in every run that night, and on
  2026-12-25 with the first page on the graphics card: its second browser always draws in software. The chart
  has the same limit (`useLateChart.ts`): "The chart did not load…" stays for 10 s, then only the unopened
  helm is left. In the chart-pins test **Open chart** was clicked and no chart came; the next run passed. In
  both cases the same button tries again, but the specs press it once.
- On 2026-12-25 `journeys-bank` failed for another reason, which is a bug in the game: it pressed **Bank** at the
  quay while the town was still loading, and the bank window closed when the town opened. The deposit had gone
  through. Until that is fixed, read the screenshot: a town without the bank window is this bug.
- A retry (`--retries=1`) of a test that commissions a captain gets 422, because the account already has one.
  Judge the first attempt.

On repeated direct runs a 429 from
`POST /api/v1/auth/guest` can mean the local IP has used its hourly guest allocation (50 in the local stack, 10 in production).
`make journeys-online` clears the limiter for the test stack before running.

## Guests and nameplates

A guest voyage starts with `POST /api/v1/auth/guest` and an empty JSON body (`{}`); the answer is
201 `{"guest":{"label":"Guest 4821"}}` (200 for a session that already holds one), 403
`guest_play_closed` while the switch at `/admin/settings` is off, 503 `guest_capacity` at the cap (a guest
coming back after the lease ended can meet it too: badge "The sea is full"). A guest tab left open while
somebody signs in from another tab of that browser gets 403 `guest_signed_in` and its voyage ends.
The guest then uses the same movement routes as a captain. The online build joins on its own for a
signed-in captain or a guest (every online-mode page shares the sea; there is no opt-out
parameter); the lab keeps `?mp=1`.

Two browsers, one captain and one guest, each reading the other's nameplate:
`frontend/e2e/online.spec.ts` ("a captain and a guest see each other ...", `make journeys-online`).
Closing guest play at `/admin/settings` ends a guest's voyage within one sync (badge "Guest voyage
ended", `guestVoyageEnded` set); `/admin/world` tags guests and offers "Remove ship".

Since 2026-12-13 `inspect()` also has `voyage` and `voyageActive`, and `ownPlan` carries `t0` and
`start`.

### Offline voyage journey (`?mp=1`)

`frontend/e2e/journeys-offline.spec.ts` creates its own captain (`app:user:create`), places the
ship in open Ionian water with one SQL row, signs in through the proxy, plots a 1.55 km course on
the minimap, closes the tab, reopens it under way (ETA, pose on the course, "While you were away"
note) and after arrival (pose within 40 m of the waypoint, note, Dismiss). It skips unless
`AOS_E2E_ONLINE=1`:

```sh
AOS_API_URL=http://php $S/lab-up.sh --recreate   # COMPOSE_PROJECT_NAME and LAB_PORT exported as above
(cd frontend && npx playwright install --only-shell chromium)   # once per Playwright version: this test runs on the host
cd frontend && AOS_E2E_ONLINE=1 AOS_E2E_SUITES=journeys \
  LAB_URL=http://127.0.0.1:$LAB_PORT npx playwright test e2e/journeys-offline.spec.ts
```

Use the development lab with its API proxy. The static demo ignores `?mp=1` even if a proxy
is present. The first test checks a return under way and after arrival. The second advances the fixture beyond
six hours and expects two 202 responses followed by a 200 join at the current position.
On 2026-12-25 the first passed and the second failed on its last line only: it expects the helm to read exactly
"Sails offline", and the game writes " · Sails offline" after other words. Until the spec changes, that single
failure is the test's, not the game's. Keep the fixture
in open water for the straight course.

**Pending:** a two-context `lab-eval` for two browsers, and a bound on `correctionM`.
