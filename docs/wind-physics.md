# Wind physics, sailing polars and navigation

**Status:** reference to the ocean-lab implementation, including the mass-aware hulls, footprint grounding and polar-derived tack assist. Later sections identify proposed extensions. Current numerical tuning is game design data, not measured historical ship performance. The source and JSON definitions are authoritative for the current prototype; update this document and diagram when their semantics change.

## 1. Design goals and responsibility

Wind is a central gameplay mechanic: direction and strength determine the best sailing courses, trade-route time, manoeuvrability, sail fill and weather decisions. Sailing must feel like handling a vessel with weight and momentum, not driving a car. Aim for accessible arcade-simulation, not computational fluid dynamics or a compulsory rope-by-rope simulator.

- Current gameplay: data-driven true-wind polar, sail plan, cargo mass proxy, sea-state factor, speed cap, acceleration and yaw inertia, shallow-water grounding. The local lab runs a deterministic horizontal model; future PHP validation must share its semantics and fixtures.
- Presentation: apparent wind, sail/rig response, flags, heel, waves, foam/wake, audio and camera are local. Heave/pitch/roll must not change horizontal position, legal docking, proximity or economy. See [ship buoyancy and cargo physics](ship-physics.md).
- Future: versioned server-approved weather and movement plans, calibrated historical rig polars and complete route/tack planning. No continuous server tick, GPU server, paid VPS or runtime LLM required.

## 2. Units, vectors and sign conventions (binding)

See [contracts/model.ts](../frontend/packages/contracts/src/model.ts) and [contracts/math.ts](../frontend/packages/contracts/src/math.ts).

| Quantity | Convention |
| --- | --- |
| Internal units | metres, seconds, radians, kilograms |
| Display speed | 1 knot = 1852/3600 m/s |
| World axes | +X east, +Z north, +Y up |
| Ship-local axes | +X starboard, +Z bow, +Y up |
| Heading H | clockwise from north, normalized to [0, 2π) |
| True wind direction W = fromRad | where wind comes FROM, clockwise from north |
| Wave travel direction | where waves travel TO (e.g. swellToRad); not the wind-from convention |
| Signed angleDelta(a,b) | smallest rotation a → b in (-π, π]; positive clockwise |
| Rudder | -1 full port, +1 full starboard |
| Pitch / roll | bow-up positive / starboard-down positive |

Let wrap(a) normalize into [0,2π). Let delta(a,b) = wrap(b-a), subtracting 2π if the result exceeds π. The unit direction for a heading a is u(a) = (sin(a), cos(a)) in X/Z. vectorToHeading(x,z) = wrap(atan2(x,z)). Note the argument order; do not use the usual mathematical angle from +X.

| Wind FROM | W | Air velocity points toward |
| --- | ---: | --- |
| North | 0° / 0 rad | South (-Z) |
| East | 90° / π/2 | West (-X) |
| South | 180° / π | North (+Z) |
| West | 270° / 3π/2 | East (+X) |

Always label a compass bearing as FROM or TO. Wind arrows that depict air motion must point toward W+π; a wind-from pointer can instead point to the source if explicitly labelled. Do not mix the two conventions in the UI or simulation.

## 3. True wind versus apparent wind

Canonical current input is `WindState { fromRad, speedMs, gust? }`. True wind speed V is nonnegative. True-wind angle (TWA) off the bow:

```text
signedTWA = delta(H, W)
TWA = abs(signedTWA)                  // 0..π
TWAdeg = TWA * 180/π
```

Zero means sailing directly toward the wind source; 90° is wind abeam; 180° is running directly downwind. The current model uses **true** wind angle and speed to calculate propulsion. A signed angle is positive for wind from starboard, negative for wind from port (except the equivalent ±π dead-downwind direction).

Apparent wind is the air velocity relative to the moving vessel. In the current no-current/no-leeway model, vessel velocity is u(H)*S, where S is ship speed in m/s. In [wind.ts](../frontend/packages/sailing-model/src/wind.ts):

```text
airTo = u(W + π) * Vs                 // assisted sailing wind aboard
shipVel = u(H) * S
A = airTo - shipVel                    // relative air velocity, points TO
A_speed = hypot(A.x, A.z)
if A_speed < 1e-6:
    return { relRad: 0, speedMs: 0 }
A_from = wrap(atan2(-A.x, -A.z))       // negate vector to get FROM
A_rel = delta(H, A_from)                // positive from starboard
return { relRad: A_rel, speedMs: A_speed }
```

The minus signs and order of delta arguments are essential. Using atan2(A.x,A.z) as a FROM bearing reverses wind by 180°. Do not feed apparent wind into the existing true-wind polar: that would change the feedback loop and invalidate tuning. If a future model adds currents/leeway, define the reference frames and use the correct vessel velocity relative to the air; this is a separate model revision.

Example: heading north at 5 m/s, true wind from east at 5 m/s. Relative air velocity is (-5,-5) m/s; apparent wind comes from northeast, 45° starboard of the bow, speed sqrt(50) = 7.071 m/s. With no true wind but the ship still moving, apparent wind is from directly ahead at the ship speed; it does not generate free propulsion.

## 4. Points of sail and hull polars

A polar describes speed factor P(θ) by unsigned true-wind angle θ. It is symmetric between tacks in the current implementation. A factor of 0.55 means an uncapped target of 55% of the sailing wind speed (true wind lifted by the floor in §6) at full sails before other modifiers, **not** 55% of hull maximum speed. Values are dimensionless.

![Current wind polars and schematic tacking route](diagrams/wind-polars.svg)

Read the polar radially from the ship at the centre, with wind coming from the top. The illustration uses the actual checked-in piecewise-linear curves, not a universal sine formula. The right-hand route illustrates alternating close-hauled legs. Section 9 describes how the lab chooses the switching point.

| Angle off the bow | Point of sail | Behaviour |
| --- | --- | --- |
| 0° | Head to wind / in irons | No sustained sail propulsion |
| Inside hull's zero-polar sector | No-go | Coast on existing momentum while turning; cannot sustain course |
| ~40–60° | Close-hauled | Upwind progress on an oblique heading, depending on rig |
| ~60–80° | Close reach | More open wind angle |
| 90° | Beam reach | Wind from the side |
| ~100–165° | Broad reach | Wind from aft quarter |
| 180° | Run | Wind directly astern |

Angle labels are approximate nautical descriptions, not rigid thresholds for gameplay. The lab HUD uses fixed display bands for the brig: close-hauled up to 75°, beam reach 75–105°, broad reach 105–150°, running from 150° (no separate close reach); see the [polar figure](diagrams/wind-polars.svg). Each rig has its own polar table, linearly interpolated in [sailing-model/model.ts](../frontend/packages/sailing-model/src/model.ts):

```text
Given θ between consecutive angles a and b:
t = (θ - a) / (b - a)
P(θ) = p[a] + (p[b] - p[a]) * t
```

The actual current tables are:

| Hull | Angle samples (degrees) | Speed factors (same order) |
| --- | --- | --- |
| [Merchant brig](../shared/data/ships/hero-merchant.json) | 0, 36, 49, 65, 90, 120, 150, 180 | 0, 0, .27, .41, .65, .75, .65, .55 |
| [Lateen coaster](../shared/data/ships/lateen-coaster.json) | 0, 32, 44, 60, 90, 120, 150, 180 | 0, 0, .36, .56, .90, .88, .80, .68 |
| [Three-mast trader](../shared/data/ships/three-mast-trader.json) | 0, 40, 52, 68, 90, 120, 150, 180 | 0, 0, .26, .46, .73, .80, .74, .60 |

The coaster can sail closer to the wind and the trader makes its best speed on a broad reach. Their zero-speed sectors are ±32° and ±40° respectively. The brig’s is ±36°. The brig's maximum P is 0.75 at 120°, not dead downwind. Between 36° and 49° the factor rises continuously, e.g. P(42.5°)=0.135.

Validate hull data before use: matched arrays, finite nonnegative factors, strictly increasing angles, endpoints 0° and 180°, documented zero sector, positive mass, capacity and handling constants. The present interpolation assumes valid content. Proposed tuning: let a lateen coaster be useful on upwind/coastal routes and a square-rigged merchant excel on suitable reaches and long trade routes; establish exact differences by playtesting, not fabricated historical polar measurements. Plot loaded and empty curves in diagnostic tools as needed.

## 5. Sail plan and sail fill (current)

| Sail plan | Area/power multiplier q |
| --- | ---: |
| Furled | 0 |
| Reefed | 0.6 |
| Full | 1 |

These are gameplay multipliers rather than literal sail-area measurements. The visual fill target is:

```text
fillTarget = q * clamp(P(TWA) / 0.22, 0, 1)
fillNext = fill + (fillTarget - fill) * (1 - exp(-dt / 1.8))
```

Sail fill eases into a luffing/filled state with 1.8 s response time. It is presentation data; the current target-speed calculation uses q directly, not the lagged fill. With sails furled and sweeps stowed, a moving ship coasts toward zero speed. A vessel passing through the no-go sector loses sail drive, not all its momentum instantly.

### Sail orientation and pressure (presentation)

RigState passes apparent wind angle/speed, sail state, fill and reduced-motion preference to ship visuals. Square sails should brace their yards to a plausible angle, fore-and-aft sails should swing to a plausible leeward side, and near-headwind sails should visibly luff. Match sail orientation, pennants, rig anchor points and billow to the same wind-from/relative-angle convention. Reefed/furled silhouettes must be distinguishable. Use smoothly bounded changes rather than snapping at ±π or a tack; reduced motion may suppress nonessential flutter but preserve clear sailing information.

The direction-specific pressure/heel formula in section 8 is the current implementation. Exact aerodynamic sail trim angles, stall, lift/drag coefficients and manual sail-by-sail controls are not authoritative gameplay calculations in this model. If we later model them, use rig-specific bounded trim curves or a calibrated force model and revalidate the polar; do not multiply a separate apparent-wind force into the true-wind polar without redesign. Automatic trim is preferred for accessible trade voyages.

## 6. Exact target speed and weather modifiers

The [horizontal step](../frontend/packages/sailing-model/src/model.ts) uses the stronger of sail and oar propulsion. Let f = clamp(loadFraction, 0, 1), Me be empty mass and C be cargo capacity in kg. For all equations below, `smoothstep(x) = u²(3 − 2u)` with `u = clamp(x, 0, 1)`. Use the [sweep deployment](../frontend/packages/sailing-model/src/rowing.ts) after advancing it for this tick.

```text
massRatio = 1 + f * C / Me
gale = smoothstep((V - 12) / 10)                 // V in m/s
eff = (sails == full) ? (1 - 0.48*gale) : (1 - 0.12*gale)
sea = passageSpeedFactor[seaState or breeze]
Vs = V >= Vfull ? V : Vfloor + (1 - Vfloor/Vfull) * max(V, 0)   // sailing wind
sail = sea * eff * min(hull.maxSpeedMs, P(TWA) * Vs * q)
pull = smoothstep((deployment - 0.72) / 0.28)
draft = hull.draftEmptyM + f*(hull.draftLoadedM-hull.draftEmptyM)
clearance = shallowestFootprintDepth - draft - squat
shoal = 0.32 + 0.68 * clamp(clearance / (2*draft), 0, 1)
target = shoal * max(sail, pull * hull.rowingSpeedMs) / massRatio^0.22
```

### Sailing wind floor

Real forecast wind (MET Norway) is often 2–5 kn in the Mediterranean. Fed straight into the polar, that left a brig close-hauled at about 1.2 kn, so the sails drive with a lifted **sailing wind** Vs instead of the reported speed V. `sailingWindFloorMs` (Vfloor, 4 m/s, about Force 3) and `sailingWindFullMs` (Vfull, 25 m/s, the weather service's gameplay cap) live in the [shared voyage settings](../shared/data/sailing/voyage.json). The lift is linear: a flat calm sails like 7.8 kn, an observed 3.7 kn like 10.9 kn, 12 kn like 17.9 kn, and the lift is gone at Vfull. Direction is never changed.

The [TypeScript predictor](../frontend/packages/sailing-model/src/model.ts), [PHP movement](../backend/src/Movement/Sailing.php) and [offline replay](../tools/sailing/deep-water.php) use Vs for sail drive. Keep this assist for passage times in light Mediterranean winds. The compass reports the observed wind and Force, with “Sails draw … kn” showing the assisted value separately. The rig, heel, flags and audio use apparent wind computed from Vs and through-water speed. The [wave spectrum](sea-rendering.md#water-under-the-hull-and-at-the-horizon) uses sustained Vs. The surface ripples and spray use the frame’s sailing wind, including gusts. Apply the lift once in each case. The server still uses observed wind for the sea-state passage factor, gale penalty and anchor drift.

The smooth onset keeps short rough-water passages from losing disproportionate speed when gusts cross the gale threshold. The storm penalty begins above 12 m/s (~23.33 kn) and saturates at 22 m/s (~42.76 kn). Full sail efficiency drops to 0.52; reefed efficiency bottoms at 0.88, with its separate q=0.6. Strong winds can therefore make reefing more effective at an appropriate heading. Wind and rough water are independent inputs.

| Sea state | Current passage speed factor |
| --- | ---: |
| calm | 1.00 |
| breeze | 1.00 |
| rough | 0.89 |
| storm | 0.71 |

Apply the [sea multiplier](../shared/data/ocean/weather.json) once. With unchanged wind, the storm state reduces the sail term to 71% of its Breeze value. In zero wind the sail term falls to the floor, P(TWA) × Vfloor × q. It still vanishes in the no-go sector, where the sweeps remain the way out.

For a brig in deep water with sweeps stowed, take 8 m/s true wind at 120° TWA, full sails, half cargo and Breeze. Me=160,000 kg, C=120,000 kg, f=0.5, massRatio=1.375, P=0.75, eff=1. Vs = 4 + 0.84 × 8 = 10.72 m/s, and P × Vs = 8.04 m/s is above the 6.4 m/s hull cap. Target = 6.4 / 1.375^0.22 = **5.967 m/s** (about 11.6 kn). This is an asymptotic target, not instantaneous speed.

The model is deliberately phenomenological: P and the mass exponent are tuned values, not a calculation of actual aerodynamic force or hydrodynamic resistance. A physical refinement could use F = 0.5*rhoAir*A*Vapp²*C(angle,trim) and project drive/side force, balanced against hydrodynamic drag. That would be a different model requiring an explicit reference frame, rig data and calibration; it is not implemented or a prerequisite.

## 7. Momentum, steering and grounding (current)

The lab predicts horizontal motion at 30 Hz using the [shared voyage settings](../shared/data/sailing/voyage.json). For a free ship, evaluate §6 at the previous pose, including squat at the previous speed. Anchored and moored ships follow separate rules.

```text
inertia = 1 + 0.65*(massRatio-1)
coast = hull.coastTimeSec * (sails == furled ? 0.4 : 1)
tau = inertia * (target < oldSpeed ? coast : hull.accelTimeSec)
speed = oldSpeed + (target - oldSpeed) * (1 - exp(-dt/tau))
if not wasGrounded: speed = max(0, speed - clamp(-4*clearance, 0, 2)*dt)

touching = wasGrounded or wasScraping
r = (1-pull) * smoothstep((noGoEdge - TWA) / oneDegree) * smoothstep(1 - speed/0.8)
if touching: r = 0
floor = lerp(touching ? 0.32 : 0.04 + 0.18*r, 0.34, pull)
steerage = 0.49 * hull.maxSpeedMs
authority = clamp(floor + speed/steerage, 0, 1)
yawScale = lerp(hull.maxYawRateRadS, noGoEdge/(0.22*22 seconds), r)
yawTarget = clamp(rudder,-1,1)*yawScale*authority/(1 + 0.27*f)
yawAccel = hull.yawAccelRadS2/(1 + 0.32*f)
way = touching ? 0 : smoothstep((speed - hull.rowingSpeedMs)/(steerage - hull.rowingSpeedMs))
yawTau = 0.42 * way * hull.maxYawRateRadS / yawAccel
error = yawTarget - oldYawRate
delta = (yawTau > 0 and abs(error) > 1e-8) ? error*(1 - exp(-dt/yawTau)) : error
yawRate = oldYawRate + clamp(delta, -yawAccel*dt, yawAccel*dt)
heading = wrap(oldHeading + yawRate*dt)

cruisingYaw = hull.maxYawRateRadS/(1 + 0.27*f)
drag = 0.035 * way * yawRate^2 / (cruisingYaw * inertia)
speed = speed * exp(-drag*dt)
scale = touching ? 1 : lerp(4.3, 1.35, (1-way)*smoothstep(abs(yawRate)/cruisingYaw))
nextPos = oldPos + u(heading)*speed*dt*scale
```

At or below the hull’s rowing speed, or while touching bottom, `way` is zero. Only the acceleration limit controls how quickly yaw approaches its target. At cruising speed the helm eases in and the hull keeps swinging after release. Drag reduces speed through the water in proportion to yaw rate squared. The voyage scale shortens tight manoeuvres at low speed. From 49% of hull speed onward it stays at 4.3× through the turn. Neither calculation samples visual waves, heel or buoyancy.

The lab checks the proposed footprint against chart datum, then resolves hull pairs in vessel-ID order. Glancing contact can slide and a turn toward deeper water can allow refloating. See [contact rules](ship-physics.md#horizontal-contact-at-30-hz) and [measured turning circles](ship-physics.md#loaded-waterline-and-handling).

The recovery term peaks at rest inside the sector. It fades over the final degree before the polar begins to drive, and fades with speed up to 0.8 m/s. Calibrating the stalled yaw scale against each rig's no-go angle lets the wide-sector trader bear away within 31 s. With sweeps stowed the ship pivots without gaining speed. From rest, empty hulls cleared the edge in 21.9–22.3 s and laden hulls in 27.8–28.3 s with full rudder in either direction. [Stalled-turn trials](../frontend/packages/sailing-model/src/gusts.test.ts)

[LocalShipSimulator](../frontend/packages/sailing-model/src/simulator.ts) uses 1/30 s steps, interpolates the last two states for rendering, and caps accumulated work at ten steps per advance (drops excess local time on long frames). Same inputs and number of fixed steps give the same result, not necessarily equal elapsed wall-clock progress across arbitrarily long stalls. For the future server, do not discard authoritative voyage time because a client stalls. Bound the accepted segment and catch-up work and reconcile to server time.

## 8. Apparent wind pressure and heel (current)

[wind.ts](../frontend/packages/sailing-model/src/wind.ts) approximates lateral sail pressure through a squared wind-speed term. It uses apparent wind, not the true-wind speed polar.

```text
pressure = clamp((A_speed / 11.5)^2, 0, 1.15)
maxHeel = 0.20 rad by default
heel = -sin(A_rel) * pressure * clamp(sailFill, 0, 1) * maxHeel
```

Positive roll is starboard down. Wind from starboard pushes the port side down. Wind exactly from ahead or astern, zero apparent wind and furled sails all give zero wind heel. With full canvas, apparent beam wind at 11.5 m/s gives 0.20 rad of heel. Stronger wind can raise this to 0.23 rad (13.2°). The buoyancy solver damps the sum of wind, turn and wave contributions. Cargo mass determines the visual natural periods. The lab uses centred cargo and also provides a pure calculation for the trim and list of an explicitly positioned load. [Ship physics](ship-physics.md#mass-stiffness-and-response)

Use the same apparent wind signal for sail animation, local audio and heel so they tell a consistent story. Do not exaggerate visual rocking into camera roll or make higher quality settings change speed/grounding.

## 9. Tacking, navigation and waypoints

A ship cannot sustain a straight upwind route inside its hull-specific no-go sector, but it can make progress toward the wind by sailing at oblique headings and alternating tacks. Momentum may carry it through the no-drive zone during a turn. Turning the bow through the wind is tacking; turning the stern through the wind is gybing. Both must respect yaw and speed rules.

### Implemented trader pilot

The pilot steers an active destination. The lab decides when to set sail. After cast-off, a waiting active destination uses the same activation rule as a destination picked at sea. Paused routes stay paused. Keep the [departure regression](gameplay-demo.md#planning-before-undocking) separate from polar or hazard tuning.

The [passage planner](../frontend/apps/ocean-lab/src/autopilot.ts) starts with reefed sail from rest. It waits five seconds before making full sail. It reefs immediately at the gale cue, within two hull lengths of a landing, during a constrained departure or when the final mark is within loaded run-out at top speed plus five seconds of travel. At a jetty with no safe immediate turn it can row ahead, rechecking clearance once per second for up to 30 seconds.

Automatic propulsion compares direct sailing, a pair of tacks and the loaded sweeps by progress toward the mark. On an upwind leg the estimated sailing speed along the bearing is the close-hauled speed multiplied by `cos(close-hauled angle) / cos(bearing angle off wind)`, discounted for a turn across the wind every two half-widths of the course. For a shorter run to a stop, the turn cost is spread over the remaining distance. The local pilot carries speed through intermediate marks. A moving ship under local control waits five seconds before rowing through a lull and returns to sail when sailing wins again. The [server pilot](movement-sync.md#offline-voyages) makes a fresh choice on each voyage step and each change of leg. A [close channel](mediterranean.md#coastal-routing) calls for oars immediately.

If even the best polar angle yields less than 80% of rowing speed for five seconds, the pilot furls and rows. Above 120% for five seconds it ships the oars and sets a reef before considering full sail. Comparing best speed avoids interpreting a tack through irons as a calm. A manual propulsion order overrides trim for one leg. **Auto sails** gives the pilot the next choice without resetting tack history. Final stopping still applies.

The player can mark a waypoint and NPC traders follow their own routes. Each active waypoint, including each leg of a planned route, starts a planner with its own tack, leg start time and clearance-check time. The pilot samples the hull polar every 0.1° at setup and uses the angle maximising upwind VMG, `P(θ) × cos(θ)`. That gives 56.3° for the brig. Outside that sailing cone it can steer directly. Within the cone it starts close-hauled on the current tack when the gain covers the cost of turning.

On the opposite layline, the bearing to the waypoint reaches the other close-hauled angle. The pilot changes tack when it has held the leg for 60 / 4.3 seconds (about 14 s) and recovered 80% of its close-hauled deep-water speed for the current sail plan, load, sea and wind. At 900 / 4.3 seconds (about 209 s) it can change an upwind leg even below that speed. Speed changes leave the tack and its timer intact. The pilot uses the same bounded rudder and yaw dynamics as manual steering. The pilot rounds intermediate marks within the bow length plus two seconds of straight-line ground speed, bounded to 35–75 m in open water and tightened to 8 m near shore. Steering manually clears every stop. Sail and rowing changes leave the route active. Under oars alone the pilot can steer directly into the wind.

For a fixed final mark the pilot estimates coasting distance each tick from the [sailing model](../frontend/packages/sailing-model/src/model.ts). Integrating exponential decay gives `groundScale × τ × max(speed − 0.05, 0)` metres, where τ includes cargo inertia and the furled coast factor. Residual pull adds `groundScale × 0.5 × remainingCatchSec × hull.rowingSpeedMs`. This straight-line estimate omits turn drag and the reduction in voyage scale during a turn. When the remaining distance falls within that forecast, the pilot furls, ships the sweeps and steers toward the mark. If a turn or drag leaves the ship short, the pilot lines up the bow and uses the sweeps to finish. With sweeps stowed, within 5 m and at or below 0.05 m/s, the lab sets residual speed and yaw to zero without changing position. The pilot disengages and keeps the mark. The tolerances are lab defaults. [Arrival trials](../frontend/apps/ocean-lab/src/arrival.test.ts)

Once per simulated second the planner forecasts the turn and run-out using the hull model. It samples footprint depth and squat at intervals of at most half a beam, reserves 0.25 m below the keel, and allows room for a loaded turn inside chart bounds. An unsafe course can force an early tack. When neither tested course is safe, the lab furls the player's sails and reports “Waypoint unreachable”. Loss of distance progress over two maximum dwells also ends the attempt. A planned route pauses with the unreachable reason and keeps the stop for editing or resuming. This local forecast can decline passages requiring a wider detour. Global coastal routing and port-approach validation remain proposed. [Planner](../frontend/apps/ocean-lab/src/autopilot.ts)

![Tack planner states](diagrams/tack-planner.svg)

*Tack planner states and transitions with the brig's constants, plus the irons recovery that stepShip applies in every state.*

<details><summary>Mermaid source</summary>

```mermaid
stateDiagram-v2
  [*] --> Manual
  Manual --> Direct: set waypoint
  Direct --> OnTack: bearing within 56.3° of the wind
  OnTack --> OnTack: layline, dwell ≥ 14 s and 80 % speed, or dwell ≥ 209 s
  Direct --> HazardHold: forecast unsafe, escape tack clear
  OnTack --> HazardHold: forecast unsafe, escape tack clear
  HazardHold --> OnTack: 14 s elapsed
  Direct --> Arrived: stopped at last mark
  OnTack --> Arrived: stopped at last mark
  HazardHold --> Arrived: stopped at last mark
  Direct --> Unreachable: unsafe endpoint, no progress, no escape
  OnTack --> Unreachable: unsafe endpoint, no progress, no escape
  HazardHold --> Unreachable: unsafe endpoint, no progress, no escape
  Arrived --> Manual
  Unreachable --> Manual: sails furled
  Direct --> Manual: manual steering
  OnTack --> Manual: manual steering
  HazardHold --> Manual: manual steering
```

</details>

## 10. Regional weather and gusts

`effectiveWind(snapshot, serverUtcSec)` evaluates a region-wide speed multiplier inside an accepted weather revision. Its integer key hashes the region ID, revision, wave seed and UTC-aligned 150 s pair index. Four pairs fit a 10-minute block. Each pair has two 75 s lobes of equal amplitude and opposite sign. Each lobe has a 35–70 s plateau and equal smoothstep ramps of 2.5–20 s. Their integrals cancel exactly over the pair, including at a block boundary. The scheduled multiplier ranges from 0.85 to 1.15, with 1.0 at each lobe boundary. The returned speed already includes the factor. A rough sea can cross 12 m/s. [Gust schedule](../frontend/packages/sailing-model/src/gusts.ts)

![Gust schedule, one ten-minute block](diagrams/gust-schedule.svg)

*One 10-minute block from the real `effectiveWind`, with the 12 m/s gale band and the 12.5/11.5 m/s HUD hysteresis. Regenerate with `node docs/diagrams/src/gust-schedule.mjs`.*

The lab clock substitutes for server UTC. The [local forecast](island-fixture.md#clock-forecast-and-gusts) blends the mean wind over time and uses the nearer preset for sea-state penalties. Manual wind or sea edits hold the forecast. Cosmetic gusts always feed the frame context, apparent wind, rig, heel and audio. Gameplay gusts require the lab flag described in the [island fixture](island-fixture.md#clock-forecast-and-gusts). The player and traffic sample gameplay wind on the same 30 Hz clock. Sea-state passage penalties continue to use the selected preset.

Proposed for the MMO are PHP parity fixtures and server-approved revision transitions. Direction shifts of ±5–8° over 3–6 minutes would be composed inside `effectiveWind` after planner trials. Coastal shelter belongs to visual rendering. Gusts create no weather revisions or per-frame server work.

## 11. HUD and chart cues

The compass shows wind FROM bearing, effective Beaufort force, heading, speed, point of sail and sail plan. The HUD labels deviations above ×1.025 as “Gust” and below ×0.975 as “Lull”. “In irons” persists for one degree beyond the sector edge while bearing away. The tracker takes port or starboard tack from the sign of the true wind angle. It holds the previous tack in irons and within 3° of dead downwind, where small heading changes could flip the label. With sails set near the sector edge, “Luffing” starts below 0.16 fill and clears at 0.28.

The gale/reef cue enters above 12.5 m/s and clears below 11.5 m/s. It reads mean wind in the default cosmetic gust mode and effective wind in gameplay gust mode. Switching modes evaluates the new source against the entry threshold. Diagnostics still display the gusted true wind, apparent speed and signed angle from the bow, and the gust multiplier.

Wind lines start disabled so the sea and sky remain unobstructed while orbiting. **Help → Wind lines** saves the selected state when local storage is available. Reduced motion freezes the trail positions and reveal clock. The renderer advances each [wind trail](art-and-sailing.md#wind-trails) by the effective true wind velocity on the simulation clock. Candidate spawning budgets are 20, 30 and 42 for Low, Medium and High. The renderer submits at most six ribbons in one transparent, depth-tested draw. An admitted ribbon keeps its slot until its ink fades or its full padded bounds leave the frame. Vacancies favour longer visible spans and admit replacements at the beginning of their fade-in. The starting field staggers its fade phases. In close chase on Low and Medium, a replacement can start fading in while one ribbon fades out. Gusts can also bring an extra ribbon into view. The chart and chevrons continue to show direct bearing. Charted tack legs and a weather-aware ETA remain proposed.

## 12. Multiplayer contract and hosting

The existing [RegionalWeatherSnapshot contract](../frontend/packages/contracts/src/model.ts) has regionId, revision, effectiveAtMs, seaState, wind, waveSeed. Example canonical wire projection:

```json
{
  "regionId": "mediterranean-west",
  "revision": 12,
  "effectiveAtMs": 1796652000000,
  "seaState": "breeze",
  "wind": { "fromRad": 4.1887902047863905, "speedMs": 9.26 },
  "waveSeed": 182736
}
```

This is a contract example, not a deployed API endpoint. Display equivalent is wind from 240°, 18 kn (rounded). Validate finite nonnegative speeds, normalized direction, known sea/hull IDs and permitted weather version. Treat the sea state, wind and actual load as server inputs, not values submitted by the player. Server computes or validates bounded timestamped horizontal trajectories using the same model version, effective weather, ship and mass state. Split or reconcile at weather/scene/lease boundaries. Client can predict and interpolate accepted plans, but changing local wind, frame rate or graphic settings must never gain extra distance, permit impossible routes or change cargo/loot. Send only accepted state/revisions, not per-frame physics. Keep O2switch-first short HTTP polling and deterministic bounded work.

The [offline PHP reference](../tools/sailing/deep-water.php) reproduced 810 [TypeScript checkpoints](../tools/sailing/check-parity.mjs) across three hulls, three loads and three wind/sea combinations, including helm release and reversal, rowing, anchoring and berthing. Run `node tools/sailing/check-parity.mjs` from the repository root. This checks deep-water rules offline. Server authority, weather revision handling and terrain validation remain future work.

## 13. Numerical and gameplay acceptance matrix

Existing source tests: [model.test.ts](../frontend/packages/sailing-model/src/model.test.ts), [autopilot.test.ts](../frontend/apps/ocean-lab/src/autopilot.test.ts), [math.test.ts](../frontend/packages/contracts/src/math.test.ts). The [gust and recovery tests](../frontend/packages/sailing-model/src/gusts.test.ts), [route tests](../frontend/apps/ocean-lab/src/tackPlanner.test.ts), [cue tests](../frontend/apps/ocean-lab/src/windCues.test.ts) and [wind journeys](../frontend/e2e/journeys-wind.spec.ts) cover the implemented wind decisions. [Trial settings and measurements](provenance/wind-trials.json) include the oracle’s steering and arrival assumptions. Use tolerance appropriate for floating-point evaluation; compare fixed-step states, not rendered transforms.

| Fixture | Expected result |
| --- | --- |
| H=0°, W=0°, brig at rest | TWA=0; target=0, no sustained forward propulsion |
| H=350°, W=10° | signed true wind +20°, TWA=20°, no-go for all current hulls |
| H=10°, W=350° | signed true wind -20°, TWA=20°, opposite side |
| H=90° / 270°, W=0° | TWA=90° on both tacks; same speed factor, opposite signed wind |
| Brig TWA=36° / 42.5° / 49° | P=0 / .135 / .27, continuous interpolation |
| Brig TWA=120° / 180° | P=.75 / .55, broad reach faster under equal uncapped conditions |
| H=0°, S=5 m/s, W=90°, V=5 m/s | Apparent +45°, sqrt(50) m/s |
| Mirror preceding fixture to W=270° | Apparent -45°, same magnitude, opposite heel |
| V=0, S=5 m/s | Apparent wind directly ahead, true-wind target=0 |
| V=5 m/s, W=180°, H=0°, S=5 m/s | Apparent speed=0, angle convention=0, finite zero heel |
| Apparent beam wind 14 m/s, fill=1 | −0.23 rad from starboard, +0.23 rad from port |
| Brig example in section 6 | Target 5.594 m/s before acceleration at half load (massRatio=1.375) |
| Same hull/heading, sweeps stowed, V=0 or furled sails | Target zero, moving vessel slows gradually rather than instant stop |
| Same load/wind/sails, sweeps stowed, calm vs storm | Exact 1.00 vs .71 target multiplier |
| Brig full/reefed in a 23 m/s gale on beam reach, same load/sea | Reefed target greater than full with current tuning |
| Light/full cargo, same conditions | Full cargo slower acceleration and reduced yaw response; verify draft-dependent access |
| Full helm at cruising speed, then centre | Speed falls during the turn. Yaw decays after release and speed recovers on a steady reach |
| Steady rowing under bare poles | Full helm preserves rowing speed |
| Waypoint directly upwind, current assist | mustTack=true, brig course ±56.3° relative to wind. In the fixed-step open-water fixture the ship reaches the speed-dependent arrival circle within 4,000 s |
| Alternating tack planner (implemented) | Clear-water dwell, layline speed recovery, maximum dwell, early shoal tack and a blocked approach |
| Regional gusts (implemented) | Replay across seeds/revisions/regions, signed UTC, bounded plateaus/ramps and 600 s mean |
| Recovery (implemented) | 3 hulls × 2 loads × 2 rudder directions, 21–31 s with zero displacement before crossing |
| Passage fairness (implemented) | Fixed 3 km rough-water reach, three seeds within ±3% of steady. Greedy gust-aware VMG oracle within 3% on 0° and 120° passages |
| Wind presentation (implemented) | Gale and sail cue hysteresis, cosmetic/gameplay control and opt-in wind lines |
| Wind from 359° transitioning to 1° | Proposed blended wind takes shortest arc or consistent vector transition |
| Identical fixed steps at low/high render rates | Same horizontal result; long frame catch-up limit explicitly tested |
| Multiplayer/reconnect | Weather or load cannot be forged, old revision cannot override accepted plan |

Add table validation, no-go boundaries, both tack directions, reefed/furled state, zero-speed and opposing-vector edge cases, wind direction wrap, acceleration/cargo and storm modifiers to unit fixtures. Capture a diagnostic run on both tacks with visible sail/heel signs, wind HUD and polar, and compare to the numerical expectations. Test real upwind navigation and grounding separately before claiming an automatic route planner. Use the existing [ocean-lab verification skill](../.claude/skills/ocean-lab-verify/SKILL.md), including helm, waypoints, weather-time and quality-determinism journeys. For PHP parity reuse the same JSON inputs, expected output tolerances and step/revision ordering; report actual results rather than assuming success.

## 14. Decisions still open

Potential refinements include tuning the three rig polars, global route planning, port approaches, sail trim, regional wind shifts, currents, leeway and an apparent-wind force model. The lab already uses cargo mass. Cargo placement and centre of gravity remain experiments. Test and review any replacement before changing sailing behaviour. M2 needs server-controlled weather transitions even if the other refinements wait.

## Canonical implementation references

- [Sailing model](../frontend/packages/sailing-model/src/model.ts), [apparent wind and heel](../frontend/packages/sailing-model/src/wind.ts), [fixed-step simulator](../frontend/packages/sailing-model/src/simulator.ts)
- [Shared conventions](../frontend/packages/contracts/src/model.ts), [angle and unit helpers](../frontend/packages/contracts/src/math.ts)
- [Hull data](../shared/data/ships/), [weather data](../shared/data/ocean/weather.json)
- [Waypoint assistant](../frontend/apps/ocean-lab/src/autopilot.ts)
- [Art and sailing](art-and-sailing.md), [ship physics](ship-physics.md) (including [external references](ship-physics.md#references)), [game client](client.md), [roadmap](roadmap.md), [presence](presence.md)
