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

Canonical current input is `WindState { fromRad, speedMs }`. True wind speed V is nonnegative. True-wind angle (TWA) off the bow:

```text
signedTWA = delta(H, W)
TWA = abs(signedTWA)                  // 0..π
TWAdeg = TWA * 180/π
```

Zero means sailing directly toward the wind source; 90° is wind abeam; 180° is running directly downwind. The current model uses **true** wind angle and speed to calculate propulsion. A signed angle is positive for wind from starboard, negative for wind from port (except the equivalent ±π dead-downwind direction).

Apparent wind is the air velocity relative to the moving vessel. In the current no-current/no-leeway model, vessel velocity is u(H)*S, where S is ship speed in m/s. In [wind.ts](../frontend/packages/sailing-model/src/wind.ts):

```text
airTo = u(W + π) * V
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

A polar describes speed factor P(θ) by unsigned true-wind angle θ. It is symmetric between tacks in the current implementation. A factor of 0.55 means an uncapped target of 55% of true wind speed at full sails before other modifiers, **not** 55% of hull maximum speed. Values are dimensionless.

![Current wind polars and schematic tacking route](diagrams/wind-polars.svg)

Read the polar radially from the ship at the centre, with wind coming from the top. The illustration uses the actual checked-in piecewise-linear curves, not a universal sine formula. The right-hand route is a conceptual future zigzag, not a claim that the current autopilot can complete that route.

| Angle off the bow | Point of sail | Behaviour |
| --- | --- | --- |
| 0° | Head to wind / in irons | No sustained sail propulsion |
| Inside hull's zero-polar sector | No-go | Coast on existing momentum while turning; cannot sustain course |
| ~40–60° | Close-hauled | Upwind progress on an oblique heading, depending on rig |
| ~60–80° | Close reach | More open wind angle |
| 90° | Beam reach | Wind from the side |
| ~100–165° | Broad reach | Wind from aft quarter |
| 180° | Run | Wind directly astern |

Angle labels are approximate nautical descriptions, not rigid thresholds for gameplay. Each rig has its own polar table, linearly interpolated in [sailing-model/model.ts](../frontend/packages/sailing-model/src/model.ts):

```text
Given θ between consecutive angles a and b:
t = (θ - a) / (b - a)
P(θ) = p[a] + (p[b] - p[a]) * t
```

The actual current tables are:

| Hull | Angle samples (degrees) | Speed factors (same order) |
| --- | --- | --- |
| [Merchant brig](../shared/data/ships/hero-merchant.json) | 0, 36, 49, 65, 90, 120, 150, 180 | 0, 0, .27, .41, .52, .55, .48, .38 |
| [Lateen coaster](../shared/data/ships/lateen-coaster.json) | 0, 32, 44, 60, 90, 120, 150, 180 | 0, 0, .29, .45, .53, .52, .45, .35 |
| [Three-mast trader](../shared/data/ships/three-mast-trader.json) | 0, 40, 52, 68, 90, 120, 150, 180 | 0, 0, .22, .38, .47, .56, .54, .44 |

The coaster can sail closer to the wind and the trader makes its best speed on a broad reach. Their zero-speed sectors are ±32° and ±40° respectively. The brig’s is ±36°. The brig's maximum P is 0.55 at 120°, not dead downwind. Between 36° and 49° the factor rises continuously, e.g. P(42.5°)=0.135.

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

Sail fill eases into a luffing/filled state with 1.8 s response time. It is presentation data; the current target-speed calculation uses q directly, not the lagged fill. A furled sail has zero target speed, but a moving ship coasts while drag slows it. A vessel passing through the no-go sector loses sail drive, not all its momentum instantly.

### Sail orientation and pressure (presentation)

RigState passes apparent wind angle/speed, sail state, fill and reduced-motion preference to ship visuals. Square sails should brace their yards to a plausible angle, fore-and-aft sails should swing to a plausible leeward side, and near-headwind sails should visibly luff. Match sail orientation, pennants, rig anchor points and billow to the same wind-from/relative-angle convention. Reefed/furled silhouettes must be distinguishable. Use smoothly bounded changes rather than snapping at ±π or a tack; reduced motion may suppress nonessential flutter but preserve clear sailing information.

The direction-specific pressure/heel formula in section 8 is the current implementation. Exact aerodynamic sail trim angles, stall, lift/drag coefficients and manual sail-by-sail controls are not authoritative gameplay calculations in this model. If we later model them, use rig-specific bounded trim curves or a calibrated force model and revalidate the polar; do not multiply a separate apparent-wind force into the true-wind polar without redesign. Automatic trim is preferred for accessible trade voyages.

## 6. Exact target speed and weather modifiers

All quantities here are the current code in model.ts unless labelled proposed. Define load f = clamp(loadFraction,0,1), empty/reference mass Me in kg and cargo capacity C in kg. See [cargo physics](ship-physics.md) for the future actual-mass, volume and placement contract.

```text
massRatio = 1 + f * C / Me
gale = clamp((V - 12) / 10, 0, 1)     // V in m/s, not knots
eff = (sails == full) ? (1 - 0.48*gale) : (1 - 0.12*gale)
sea = passageSpeedFactor[seaState or breeze]
clearance = shallowestFootprintDepth - draft - squat
shoal = 0.32 + 0.68 * clamp(clearance / (2*draft), 0, 1)
target = shoal * sea * eff * min(hull.maxSpeedMs, P(TWA) * V * q) / massRatio^0.22
```

The storm penalty begins above 12 m/s (~23.33 kn) and saturates at 22 m/s (~42.76 kn). Full sail efficiency drops to 0.52; reefed efficiency bottoms at 0.88, with its separate q=0.6. Strong winds can therefore make reefing more effective at an appropriate heading. Wind and rough water are independent inputs.

| Sea state | Current passage speed factor |
| --- | ---: |
| calm | 1.00 |
| breeze | 1.00 |
| rough | 0.89 |
| storm | 0.71 |

Source: [weather.json](../shared/data/ocean/weather.json). Do not apply the sea multiplier twice. With unchanged wind, the storm state reduces target speed to 71% of the breeze target. A calm sea need not mean zero wind; wind speed is a separate input. If V=0, target=0 regardless of apparent wind or sail fill.

Example: brig, 8 m/s true wind, 120° TWA, full sails, half cargo, breeze. Me=160,000 kg, C=120,000 kg, f=0.5, massRatio=1.375, P=0.55, eff=1. Target = 4.4 / 1.375^0.22 = **4.102 m/s** (about 7.97 kn). This is an asymptotic target, not instantaneous speed.

The model is deliberately phenomenological: P and the mass exponent are tuned values, not a calculation of actual aerodynamic force or hydrodynamic resistance. A physical refinement could use F = 0.5*rhoAir*A*Vapp²*C(angle,trim) and project drive/side force, balanced against hydrodynamic drag. That would be a different model requiring an explicit reference frame, rig data and calibration; it is not implemented or a prerequisite.

## 7. Momentum, steering and grounding (current)

For each fixed simulation step dt:

```text
tau = hull.accelTimeSec * (1 + 0.65*(massRatio-1)) * (target < oldSpeed ? 1.2 : 1)
speed = oldSpeed + (target - oldSpeed) * (1 - exp(-dt/tau))
if clearance < 0.12 m: speed *= exp(-0.8*dt)
authority = clamp(((wasGrounded or wasScraping) ? 0.32 : 0.04)
                  + speed/(0.49*hull.maxSpeedMs), 0, 1)
yawTarget = clamp(rudder,-1,1)*hull.maxYawRateRadS*authority/(1 + 0.27*f)
maxDeltaYaw = hull.yawAccelRadS2*dt/(1 + 0.32*f)
yawRate = oldYawRate + clamp(yawTarget-oldYawRate,-maxDeltaYaw,+maxDeltaYaw)
heading = wrap(oldHeading + yawRate*dt)
nextPos = oldPos + u(heading)*speed*dt
draft = hull.draftEmptyM + f*(hull.draftLoadedM-hull.draftEmptyM)
resolve terrain contact at the proposed footprint, then resolve ship pairs in vessel-ID order
```

The polar uses the old heading for this step; movement uses the updated heading. The bow, stern, shoulders and sides share one mean-sea-level clearance test. An oblique contact can slide. Turning into deeper water allows refloating. The lab resolves player and traffic capsules together after each 30 Hz tick. Steerage increases with speed; the small low-speed authority floor permits slow corrective turns in the lab. Mass increases acceleration/deceleration time; cargo fraction separately reduces yaw response. Do not claim a true moment-of-inertia solver is implemented. No current or leeway is included. See the [implemented hull model and measured turning circles](ship-physics.md#loaded-waterline-and-handling).

[LocalShipSimulator](../frontend/packages/sailing-model/src/simulator.ts) uses 1/30 s steps, interpolates the last two states for rendering, and caps accumulated work at ten steps per advance (drops excess local time on long frames). Same inputs and number of fixed steps give the same result, not necessarily equal elapsed wall-clock progress across arbitrarily long stalls. For the future server, do not discard authoritative voyage time because a client stalls. Bound the accepted segment and catch-up work and reconcile to server time.

## 8. Apparent wind pressure and heel (current)

[wind.ts](../frontend/packages/sailing-model/src/wind.ts) approximates lateral sail pressure through a squared wind-speed term. It uses apparent wind, not the true-wind speed polar.

```text
pressure = clamp((A_speed / 14)^2, 0, 1.4)
maxHeel = 0.14 rad by default (~8.02°)
heel = clamp(
    -sin(A_rel) * pressure * sailFill * maxHeel,
    -1.3*maxHeel,
     1.3*maxHeel
)
```

Positive roll = starboard down; wind from starboard (positive A_rel) creates negative heel (port down). Wind from port creates positive heel. Wind exactly from ahead/astern gives zero lateral heel; zero apparent wind or zero sail fill gives zero heel. At 14 m/s apparent beam wind and full fill, |heel|=0.14 rad. The default clamp is ±0.182 rad (~10.43°). This is a cosmetic angle added to the wave response and smoothed/clamped in the buoyancy solver, not a simulated force or gameplay capsize risk. Cargo mass determines the visual natural periods. The lab uses centred cargo and also provides a pure calculation for the trim and list of an explicitly positioned load. [Ship physics](ship-physics.md#mass-stiffness-and-response)

Use the same apparent wind signal for sail animation, local audio and heel so they tell a consistent story. Do not exaggerate visual rocking into camera roll or make higher quality settings change speed/grounding.

## 9. Tacking, navigation and waypoints

A ship cannot sustain a straight upwind route inside its hull-specific no-go sector, but it can make progress toward the wind by sailing at oblique headings and alternating tacks. Momentum may carry it through the no-drive zone during a turn. Turning the bow through the wind is tacking; turning the stern through the wind is gybing. Both must respect yaw and speed rules.

### What the current lab does

[autopilot.ts](../frontend/apps/ocean-lab/src/autopilot.ts) holds a heading toward a waypoint. At hull setup it samples the polar every 0.1° from 0° to just below 90° and selects the angle that maximises upwind velocity made good.

```text
closeHauled = argmax P(theta) * cos(theta)
d = waypoint - pos
bearing = vectorToHeading(d.x,d.z)
mustTack = abs(delta(W,bearing)) < closeHauled
course = bearing
if mustTack:
    side = sign(delta(W,H)) or +1
    course = wrap(W + side * closeHauled)
rudder = clamp(2.2 * delta(H,course) - 9 * yawRate, -1, 1)
arrived = hypot(d.x,d.z) < 60 m
```

The merchant brig holds 56.3° off the true wind when the waypoint lies closer to the wind. The zero polar through 36° defines the charted no-go sector and the In irons label. The assist holds the current tack inside its close-hauled threshold and resumes after manual steering. Layline planning and route clearance remain future work. Fixed-step tests use the real brig model at half load, full sail and 8 m/s wind and reach 3 km waypoints directly upwind and at five offsets on each tack.

### Proposed complete tacking assistance (not implemented)

- Refine tack angles for load, weather and manoeuvring reserve. For an arbitrary target bearing B, optimise projected progress as S(θ)*cos(delta(course,B)).
- Plan alternating port/starboard legs using laylines or bounded cross-track corridor and a validated waypoint graph. A layline is a course from which the destination can be approached on a chosen tack without another switch, under fixed wind and no drift. Evaluate both candidate headings, projected tack intersection with the destination approach, remaining distance, depth/shore hazards, minimum tack leg time and expected speed loss while turning. A route must stay navigable over its whole swept path; a waypoint near land must not force a tack into rocks.
- Use hysteresis, a minimum tack dwell and a state machine (sailing leg → preparing tack with steerage → turning through irons → filling on new tack → next leg). Avoid oscillation on minor gusts or heading noise. A stopped ship inside the no-go zone needs a recovery policy that respects the model's limited steerage; no free teleport or instant pivot.
- Replan on meaningful changes in wind, sea state, cargo or obstacles; avoid per-frame expensive planning. Mark impossible routes or suggest a safe alternative. Manual controls remain available; enable assistance by default for traders if approved. Future server validates route and model revisions, not client-reported speed or arbitrary coordinates.

## 10. Regional weather and gusts

Current lab uses explicit wind state, sea-state preset and local clock; weather data also defines swell travel direction, visual wave/sky parameters and a 14-second weather transition parameter. Do not infer the gameplay passage multiplier is continuously blended just because visuals blend: current target-speed code selects a discrete sea-state factor. The wind vector and travelling swell need not be aligned.

Proposed persistent world: versioned regional weather cells, seeded reproducible schedules and effective UTC times. Define wind changes in canonical world units; interpolate vectors or shortest-angle bearings with explicit zero-wind behaviour, never linearly interpolate 359° to 1° the long way. Bound gust speed/direction and time intervals. Gameplay-affecting gusts must be shared, deterministic and server-approved; purely cosmetic gusts may animate flags/cloth without changing movement or economy. Long swells can outlast changes in local wind; keep visual wave phase continuous while blending conditions. Route durations, risk, demand and shipment delays may reflect weather, but no client renderer setting may modify those outcomes.

## 11. HUD and chart requirements

- Show compass heading, wind FROM direction and speed (knots and optionally Beaufort), boat speed, true-wind angle/point of sail and sail plan. Label apparent wind explicitly if displayed. At minimum offer an accessible polar diagram and no-go arc for the current hull.
- Distinguish the zero-propulsion sector from a recommended close-hauled/assist margin. Use hatching, solid/dashed patterns, icons and text as well as colours. Make arrows unambiguous in both world and ship-relative views.
- A waypoint preview should indicate wind suitability, expected course and eventually tack legs and estimated travel time. Avoid displaying a straight-line ETA as certain for an upwind destination. Communicate luffing, reefing, stalled/grounded states, excessive wind and required course correction.
- Keep sail/wind information stable across camera zooms and graphics presets. Provide keyboard and pointer access; camera stabilisation and reduced motion preserve legibility.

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

This is a contract example, not a deployed API endpoint. Display equivalent is wind from 240°, 18 kn (rounded). Validate finite nonnegative speeds, normalized direction, known sea/hull IDs and permitted weather version. Treat the sea state, wind and actual load as server inputs, not values submitted by the player. Server computes or validates bounded timestamped horizontal trajectories using the same model version, effective weather, ship and mass state. Split or reconcile at weather/scene/lease boundaries. Client can predict and interpolate accepted plans, but changing local wind, frame rate or graphic settings must never gain extra distance, permit impossible routes or change cargo/loot. Send only accepted state/revisions, not per-frame physics. Keep O2switch-first short HTTP polling and deterministic bounded work. PHP parity is a future task, not claimed implemented.

## 13. Numerical and gameplay acceptance matrix

Existing source tests: [model.test.ts](../frontend/packages/sailing-model/src/model.test.ts), [autopilot.test.ts](../frontend/apps/ocean-lab/src/autopilot.test.ts), [math.test.ts](../frontend/packages/contracts/src/math.test.ts). Additional cases below are proposed requirements, not claims that tests have passed in this turn. Use tolerance appropriate for floating-point evaluation; compare fixed-step states, not rendered transforms.

| Fixture | Expected result |
| --- | --- |
| H=0°, W=0°, brig at rest | TWA=0; target=0, no sustained forward propulsion |
| H=350°, W=10° | signed true wind +20°, TWA=20°, no-go for all current hulls |
| H=10°, W=350° | signed true wind -20°, TWA=20°, opposite side |
| H=90° / 270°, W=0° | TWA=90° on both tacks; same speed factor, opposite signed wind |
| Brig TWA=36° / 42.5° / 49° | P=0 / .135 / .27, continuous interpolation |
| Brig TWA=120° / 180° | P=.55 / .38, broad reach faster under equal uncapped conditions |
| H=0°, S=5 m/s, W=90°, V=5 m/s | Apparent +45°, sqrt(50) m/s |
| Mirror preceding fixture to W=270° | Apparent -45°, same magnitude, opposite heel |
| V=0, S=5 m/s | Apparent wind directly ahead, true-wind target=0 |
| V=5 m/s, W=180°, H=0°, S=5 m/s | Apparent speed=0, angle convention=0, finite zero heel |
| Apparent beam wind 14 m/s, fill=1 | Wind from starboard: -0.14 rad heel; from port: +0.14 rad |
| Brig example in section 6 | target 4.102 m/s, before acceleration; half load massRatio=1.375 |
| Same hull/heading, V=0 or furled sails | Target zero, moving vessel slows gradually rather than instant stop |
| Same load/wind/sails, calm vs storm | Exact 1.00 vs .71 target multiplier |
| Brig full/reefed in a 23 m/s gale on beam reach, same load/sea | Reefed target greater than full with current tuning |
| Light/full cargo, same conditions | Full cargo slower acceleration and reduced yaw response; verify draft-dependent access |
| Waypoint directly upwind, current assist | mustTack=true, brig course ±56.3° relative to wind. In the fixed-step open-water fixture the ship reaches the 60 m arrival radius within 4,000 s |
| Future alternating tack planner | Reach upwind waypoint safely on both tacks, no oscillation, honour shoals and speed |
| Wind from 359° transitioning to 1° | Proposed blended wind takes shortest arc or consistent vector transition |
| Identical fixed steps at low/high render rates | Same horizontal result; long frame catch-up limit explicitly tested |
| Multiplayer/reconnect | Weather or load cannot be forged, old revision cannot override accepted plan |

Add table validation, no-go boundaries, both tack directions, reefed/furled state, zero-speed and opposing-vector edge cases, wind direction wrap, acceleration/cargo and storm modifiers to unit fixtures. Capture a diagnostic run on both tacks with visible sail/heel signs, wind HUD and polar, and compare to the numerical expectations. Test real upwind navigation and grounding separately before claiming an automatic route planner. Use the existing [ocean-lab verification skill](../.claude/skills/ocean-lab-verify/SKILL.md), including helm, waypoints, weather-time and quality-determinism journeys. For PHP parity reuse the same JSON inputs, expected output tolerances and step/revision ordering; report actual results rather than assuming success.

## 14. Decisions still open

Distinct historically plausible but playable rig polars; automatic tack switching and route clearance; sail trim control depth; weather/gust schedule and authoritative transitions; real cargo mass integration and CG; currents/leeway; optional later apparent-wind force model. Preserve current working sailing physics until any replacement is tested and approved. These are extensions to M0A/M2, not a commitment to implement all of them before alpha.

## Canonical implementation references

- [Sailing model](../frontend/packages/sailing-model/src/model.ts), [apparent wind and heel](../frontend/packages/sailing-model/src/wind.ts), [fixed-step simulator](../frontend/packages/sailing-model/src/simulator.ts)
- [Shared conventions](../frontend/packages/contracts/src/model.ts), [angle and unit helpers](../frontend/packages/contracts/src/math.ts)
- [Hull data](../shared/data/ships/), [weather data](../shared/data/ocean/weather.json)
- [Waypoint assistant](../frontend/apps/ocean-lab/src/autopilot.ts)
- [Art and sailing](art-and-sailing.md), [ship physics](ship-physics.md), [ocean lab](ocean-lab.md), [roadmap](roadmap.md), [presence](presence.md)
