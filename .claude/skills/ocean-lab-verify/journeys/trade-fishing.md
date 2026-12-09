# Journey: lab trading and fishing

**Run:** `$S/run.sh journeys journeys-trade` (5 tests, about 2 min; stepped). Rules: `$S/unit.sh trade`;
placement on the terrain: `$S/unit.sh --npm test:trade-tools`.
**Relies on:** `@aos/trade-lab` (fixed prices, purse, hold, docking, cast and haul, save), the lab
authority in `apps/ocean-lab/src/trade.ts` (reads pose, speed, anchor and time from the sim), Astra's
harbours and berths (Velastra (125, 43) heading 90°, Torre Grigia (2123, −1395) heading 180°), the
shared wildlife schedule for the tuna bout, and the data in `shared/data/economy/`. Decision
2026-12-09 in docs/decisions.md.
**Calibration:** (2026-12-09) the cast starts at a fractional sim time, so after `step(30)` the
countdown reads 30 or 31 s (the journey matches `haul in 3[01] s`). The Banco is 80 m deep, past the
40 m anchor cable, so the fishing step heaves to (sails furled, under 1 kn) instead of anchoring.
Summer, hour 10, `t=3540` sits inside a scheduled bluefin-tuna bout at the Banco (3524–3732 s, pinned
in `apps/ocean-lab/src/trade.test.ts`).

| # | Action | Expected |
| --- | --- | --- |
| 1 | Paused, 11:00; Velastra berth at 4 kn; read the trade HUD | "Dock at Velastra" disabled; hint "Slow below 1 kn or anchor to dock at Velastra." |
| 2 | Berth at 0 kn; click "Dock at Velastra", then "Market"; olive oil quantity 100, click "Buy 100 olive oil for 180.00 silver"; Escape | `hud-docked` "Docked at Velastra"; receipt "Bought 100 jars of olive oil for 180.00 silver at Velastra."; dialog closes; `wallet()` 12000 minor ("120.00 silver"); hold 6000 kg; `loadSource` "cargo", `loadFraction` 0.05; `hud-wallet` "Purse 120.00 silver" |
| 3 | Click Undock; `trade` a sale; `dock('atlantis')` | `hud-docked` gone; `{ok: false, reason: "Dock at a settlement to trade."}`; the bad id throws (`settlementId`) |
| 4 | Dock at Velastra, buy 100 oil and 50 wine; pose (1750, −1395) heading 90° at 6 kn, reefed; `step(1)` until within 90 m of Torre Grigia's harbour (2110, −1395); furl and anchor until holding; click "Dock at Torre Grigia"; sell both | `economy.docked` null once out of Velastra's radius; not grounded; docked; sales of 26500 and 16000 minor; round-trip profit 13500 minor (135.00 silver); empty hold, load 0 |
| 5 | Summer, 10:00, breeze, `t=3540`, sails furled; Banco centre heading 240°; `step(5)` | under 1 kn; `hud-fishing` names Banco dei Tonni and shows "birds working, tuna breaking"; `economy.fishing.bout` true |
| 6 | Click "Cast nets"; `step(30)`; `step(60)`; click "Haul"; call `haul()` again | cast recorded with the bout; "haul in 30/31 s" and Haul disabled at 30 s, enabled at 90 s; 18–27 baskets of fresh fish ("Hauled N baskets of fresh fish"); "fish scattered, cast again in 300 s"; second haul `{ok: false, reason: "No nets are out."}` |
| 7 | Torre Grigia berth; `dock`; sell the catch | purse up by 220 × baskets |
| 8 | `t=3000` (no bout) on the Banco: `cast`; pose at 5 kn; `step(1)` | cast `bout: false`; then no cast, empty hold, message "Nets fouled and lost their catch: the ship made way above 1 kn." |
| 9 | Velastra berth: dock, buy 40 salted fish; reload; Help › "Reset lab save", Escape; reload | after the first reload the purse, hold and dock are unchanged, no `loadProblem`, load 0.02; after the reset "Purse 300.00 silver" and an empty hold; after the second reload, 30000 minor |

Related: cargo mass driving draft and speed is [cargo load](cargo-load.md); the tuna event is the
[wildlife](wildlife.md) schedule. Not covered: the tuna-boil and birds-working visuals (no renderer
yet; the cue is HUD text), the reef ground in a browser (unit-tested only), timber and salt round
trips (unit property tests), and anything server-side: there are no stock, price curve, ledger or
idempotency in the lab test, and the localStorage save is untrusted by design.
