# Journey: gunnery, the Kraken and duels

Rules: [PvE](../../../../docs/pve.md), [ship combat](../../../../docs/npc-combat.md), [practice duels](../../../../docs/duel-trial.md).

## Practice scenes

**Gunnery practice** and **Fight the Kraken** under Settings open a separate ship and supplies in a new
tab. They never touch the captain's voyage or call the API. The addresses are `/?practice=guns`,
`/?practice=kraken` and `/?practice=sighting`.

| Run | Proves |
| --- | --- |
| `$S/run.sh journeys journeys-gunnery` (1 test) | From first aim to a finished drill: 18 shot, **Next target**, **Aim at sail**, **Restart drill**. The save is unchanged and nothing calls the API. |
| `$S/run.sh journeys journeys-battle` (4 tests) | On a phone the brig turns, fires, braces, repairs and escapes. An idle brig sinks under reduced motion and **Fight again** restarts. A broadside frees a gripped ship. A phone held sideways can hit. |
| `$S/run.sh journeys journeys-kraken` (3 tests) | At `/?shot=1&kraken=1…` the creature surfaces, casts and dives; under reduced motion it idles; `practice=sighting` sounds once. |
| `$S/unit.sh atlas/kraken atlas/gunnery atlas/duel atlas/onlineKraken` | Phases, the arm meeting the hull, grips, recovery, the hunts' chart marks, the drill and the duel's client state. |

Live state: `window.__maestrale.inspect()` has `battle`, `gunnery` and `kraken`, each `null` when idle.

## Solo hunt

A solo voyage meets the same two Kraken without a server: `$S/run.sh journeys journeys-hunt` (1 test). The
chart's sign names both grounds, the ship sails into the ring, one broadside opens a keg and a crate, a
reload goes on with the same fight, and the win pays 120 silver once. The hunt lives in
`maestrale.solo.trade.v1` under `kraken`, beside the purse and hold. With two tabs, the last to sail into the ring or
open in it fights on and the other stops: [solo Kraken hunt](../../../../docs/pve.md#solo-kraken-hunt).
`$S/unit.sh soloKraken kraken/schedule` covers the save, the rest after a hunt and the schedule shared with the server.

## Online hunts and duels

`tools/kraken/local.sh` and `tools/duel/local.sh` each start their own Compose project with a private
database, seed captains, run a case and stop. The duel script audits the ledger after every case, the Kraken script
only after `journey` and the HTTP load. Run them from the repository root with
Docker, Node 24 and an `aos-php:latest` image.

| Command | Case |
| --- | --- |
| `tools/kraken/local.sh escape`, `phone` or `journey` | Browser hunt (`e2e/online-kraken.spec.ts`, suite `kraken`). `escape` is the short one: 48 s after startup on SwiftShader |
| `tools/kraken/local.sh both '4 8 12'` | HTTP load only, `line` or `sailing` for one formation. A second argument is the list of ship counts, here and for `phone` |
| `tools/duel/local.sh journey`, `decline`, `escape`, `rejoin` or `victory` | Two captains in browsers (`e2e/online-duel.spec.ts`, suite `duel`) |
| `tools/duel/local.sh patrol`, `repairs` | Bloody Viper's toll; repairs after a lost reply |
| `tools/duel/local.sh trial`, `staggered` | Nine duels: the ships in line, under way and wide apart, each with 0, 150 and 400 ms of delay |
| either script with `manual` | Prints accounts and an address, waits for Enter |

The ports are fixed (15171–15173, 18693–18695), so one checkout runs a script at a time. The database
password belongs to the checkout that created the project. Set `KRAKEN_PROJECT=aos-<yours>` to leave the
default `aos-kraken-load` and `aos-kraken-trial` alone. The duel's project is always `aos-duel-trial`:
look for it in `docker ps -a` and `docker volume ls` first, and leave another checkout's alone. The scripts
stop their containers and keep them. Remove your own with `docker compose -p <project> down`.

`journey` reloads one captain in the fight, who must be back within the 50 s lease or the server withdraws
the ship. On 2026-12-23, with two software-rendered browsers at load 17, the reload took 100 s, so the run ended on
`"withdrawn"` instead of `"fighting"`. Compare the `movement/leave` and `movement/join` times in
`docker logs <project>-php-1` before calling that a bug.

Two Kraken are always at sea, so **M** shows a mark for each and the sign in the chart's header
(`.hunt-link`) goes from one to the other, on the shared sea and on a solo voyage.

`run.sh` does not know the suites `kraken` and `duel`; only these scripts provide their fixtures.
