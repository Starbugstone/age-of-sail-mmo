# Journey: lab trading and fishing

Use the steps below for manual island checks. Run `$S/unit.sh trade-lab trade.test contractCourse voyageSave` for rules and
`$S/unit.sh --npm test:trade-tools` for placement on the terrain.
**Relies on:** `@aos/trade-lab` (fixed prices, purse, hold, docking, cast and haul, save), the lab
authority in `apps/ocean-lab/src/trade.ts` (reads pose, speed, anchor and time from the sim), Astra's
harbours and berths (Velastra (125, 43) heading 90°, Torre Grigia (2123, −1395) heading 180°), the
shared wildlife schedule for the tuna bout, and the data in `shared/data/economy/`. Decision
2026-12-09 in docs/decisions.md.
At midnight, verify ground movement and one haul from a saved cast. Use `fishing=fixture` only for the fixed-coordinate steps below.

**Calibration:** (2026-12-09) the cast starts at a fractional sim time, so after `step(30)` the
countdown on the `hud-haul` button reads 30 or 31 s (the original journey matched `Haul in 0:3[01]`). The Banco is 80 m deep, past the
40 m anchor cable, so the fishing step heaves to (sails furled, under 1 kn) instead of anchoring.
Summer, hour 10, `t=3540` sits inside a scheduled bluefin-tuna bout at the Banco (3524–3732 s, pinned
in `apps/ocean-lab/src/trade.test.ts`).

| # | Action | Expected |
| --- | --- | --- |
| 1 | Paused, 11:00; Velastra berth at 4 kn and read the trade HUD; press B | No "Dock at Velastra" button; hint "Slow below 1 kn or anchor to dock at Velastra."; B opens no market while undocked |
| 2 | Berth at 0 kn; click "Dock at Velastra", choose Market and wait for the walk to finish, set olive oil quantity to 100 and click "Buy 100 olive oil for 180.00 silver"; Escape, E to reopen Market, Escape, then Board ship | `hud-docked` "Docked at Velastra · Merchants"; receipt "Bought 100 jars of olive oil for 180.00 silver at Velastra."; Escape returns focus to the port canvas; `wallet()` 12000 minor ("120.00 silver"); hold 6000 kg; `loadSource` "cargo", `loadFraction` 0.05; `hud-wallet` "Purse 120.00 silver" |
| 3 | Click Undock; `trade` a sale; `dock('atlantis')` | `hud-docked` gone; `{ok: false, reason: "Dock at a settlement to trade."}`; the bad id throws (`settlementId`) |
| 4 | Dock at Velastra, buy 100 oil and 50 wine; pose (1750, −1395) heading 90° at 6 kn, reefed; `step(1)` until within 10 m of Torre Grigia's charted anchorage (2028, −1395); furl and anchor until holding; click "Dock at Torre Grigia" and walk to the market; sell both | `economy.docked` null once out of Velastra's radius; not grounded; docked; sales of 26500 and 16000 minor; round-trip profit 13500 minor (135.00 silver); empty hold, load 0 |
| 5 | Summer, 10:00, breeze, `t=3540`, sails furled; Banco centre heading 240°; `step(5)` | under 1 kn; `hud-fishing` names Banco dei Tonni and shows "Birds working · tuna breaking"; `economy.fishing.bout` true |
| 6 | Click "Cast nets". Step to 30 s, 59 s, 61 s and 90 s. Click "Haul" and call `haul()` again. | cast recorded with the bout; "Haul in 0:30/0:31" at 30 s; disabled through 59 s and enabled at 61 s; 18–27 crates of fresh fish ("Hauled N crates of fresh fish"); "Banco dei Tonni rests · 5:00"; second haul `{ok: false, reason: "No nets are out."}` |
| 7 | Torre Grigia berth; `dock`; sell the catch | purse up by 220 × crates |
| 8 | `t=3000` (no bout) on the Banco: `cast`; pose at 5 kn; `step(1)` | cast `bout: false`; then no cast, empty hold, message "Nets fouled and lost their catch: the ship made way above 1 kn." |
| 9 | Velastra berth: dock, buy 40 salted fish; reload; Help › "Reset lab save", Escape; reload | after the first reload the purse, hold and dock are unchanged and the pose is back at the berth (125, 43, 90°, 0 kn) even from the default URL, no `loadProblem`, load 0.02; after the reset "Purse 300.00 silver" and an empty hold; after the second reload, 30000 minor |
| 10 | At 390×844, dock in Velastra, open the Market, use the steppers, Max buy and Max sell on olive oil | Cards stack without horizontal scrolling. Max buy sets 166 (298.80 silver). After purchase Max sell sets 166 (265.60 silver). The heading and receipt stay visible when scrolling. |
| 11 | Open Chart, then zoom once | The legend identifies the fishing-ground symbol. Both hatched circles are centred on the charted grounds at radii of 300 m and 130 m in both views |

Run `$S/captures.sh -g 'navigation HUD|market order|fishing HUD'` to check the chart’s six-pixel
spacing, the market at 1280×720 and 390×844, and the fishing HUD before and after the nets are ready.
The fishing capture also checks "Nets full" at the end of the cast.

Related: cargo mass driving draft and speed is [cargo load](cargo-load.md); the tuna event is the
[wildlife](wildlife.md) schedule. The tuna-boil and birds-working visuals are the [boil journey](wildlife.md#tuna-boil). Not covered: timber and salt round
trips (unit property tests), and anything server-side: there are no stock, price curve, ledger or
idempotency in the lab test, and the localStorage save is untrusted by design.

## Net on the water

At the Banco, check the rendered cast, cork freeboard, spread, raised fish, working
deckhand and stowed gear during cooldown. After fouling, check the trailing gear and its
removal. Read `inspect().ship.net` after `nextFrames(1)`. The phase follows the clock even when
the camera is too far away to draw the gear. An empty hold receipt has zero fish in the bunt.

- At 30 s, check for two ends near the working rail, a curved line of 41 corks and a
  diamond weave fading into the waves. At heading 0, the brig spans about 18.6 m on X
  and 29.6 m on Z. Compare all hulls against the [measured spans](../../../../docs/provenance/ships.md#fishing-net).
- At 6.5 s after a successful haul, check the folds around the fish, the bridle and
  the water draining from the bag. `floatCount` still reports 41 sampled positions as
  the corks gather. Reduced motion keeps the lift and catch and omits spray and drops.
- Within 78 m, expect two net draws during a quiet soak and three with fish, including
  a successful haul on Low. Low omits breaches. Beyond 240 m and during cooldown,
  expect zero net draws.

From the repository root, render a whole cycle with the real commands and a compressed soak:

```sh
S=.claude/skills/ocean-lab-verify/scripts
common='fishing=fixture&paused=1&quality=medium&sails=furled&season=summer&hud=0&heading=0&windFrom=85&zoom=0.2'
VIEWPORT=800x480 "$S/media.sh" net-secca-cycle 73 "$common&x=1060&z=-220&hour=12&sea=calm" "$(cat "$S/evals/fishing-cycle.js")"
VIEWPORT=800x480 "$S/media.sh" net-banco-cycle 73 "$common&x=1500&z=-2500&t=3540&hour=18.5&sea=breeze" "$(cat "$S/evals/fishing-cycle.js")"
```

For matched whole-scene draw counts, put the paused brig on the Banco during the bout:

```sh
VIEWPORT=850x510 "$S/lab-eval.sh" "$common&x=1500&z=-2500&t=3540&hour=12&sea=breeze&orbit=-60" "$(cat "$S/evals/fishing-draws.js")"
```
