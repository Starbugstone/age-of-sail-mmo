# Ship buoyancy, weight and cargo physics

**Status:** documentation of the existing ocean-lab implementation plus a proposed three-point, mass-aware refinement. The maintainer recalls a separate three-point buoyancy and cargo design; that original document could not be located in the repository or available conversation/file history. The proposal here is a reconstruction, not a verbatim recovery. The point arrangement, equations, parameters and adoption criteria require validation. This commit changes documentation only.

## 1. Goal

A wooden sailing vessel should feel like a massive object displacing water, not a mesh moving along a blue surface. A loaded trader rides lower, accelerates and turns more slowly, and responds differently to swells. Loading a dense commodity should affect mass independently of how much hold space it occupies. If we model cargo placement, unevenly loaded cargo should change the ship's trim, list and stability. The ship and water should remain visually coherent at every camera zoom.

Use a lightweight arcade-simulation model suitable for the browser and the O2switch-first backend; no server rigid-body loop, GPU physics requirement or full fluid simulation. Keep authoritative horizontal movement and gameplay consequences separate from client-only wave response.

## 2. Current implementation (reference baseline, 7 December 2026)

- [Ocean buoyancy solver](../frontend/packages/ocean/src/buoyancy.ts): a least-squares plane fitted to sampled water heights, with precomputed coefficients for the hull footprint; exponential smoothing of heave, pitch and roll, clamped angles and a separate wind-heel input.
- [Hero merchant visual spec](../frontend/packages/ships/src/specs/hero-merchant.json), [lateen coaster](../frontend/packages/ships/src/specs/lateen-coaster.json) and [three-mast trader](../frontend/packages/ships/src/specs/three-mast-trader.json): each currently exports eight waterline points (four longitudinal stations, paired port/starboard).
- [Portable sailing model](../frontend/packages/sailing-model/src/model.ts): loadFraction in [0,1], hull empty mass and cargo capacity, linear draft interpolation, cargo-dependent target speed, acceleration time and yaw response. Grounding uses the current draft and the world elevation query at the candidate position. This is not a swept, attitude-aware hull collision model.
- [Hero merchant hull tuning](../shared/data/ships/hero-merchant.json) and [sailing-model tests](../frontend/packages/sailing-model/src/model.test.ts): the 30 m × 8 m brig is configured with 160,000 kg empty mass, 120,000 kg cargo capacity, and draft 2.6–3.6 m. Full cargo gives a mass ratio of 1.75 relative to empty. These are tuning data, not verified historical measurements.

The existing equations are approximately:

```text
f = clamp(loadFraction, 0, 1)
massRatio = 1 + f * cargoCapacityKg / massEmptyKg
draftM = draftEmptyM + f * (draftLoadedM - draftEmptyM)
target speed factor from mass = massRatio ^ (-0.22)  // before the speed cap
acceleration time = hull.accelTimeSec * massRatio    // additional braking modifier
yaw target divisor = 1 + 0.4 * f
yaw acceleration divisor = 1 + 0.5 * f
visual draft offset = (0.5 - f) * draftRangeM
visual damping time scale = 1 + 0.65 * f
```

The existing heave/attitude model samples the water surface rather than applying actual buoyant forces. There is no cargo centre-of-mass calculation, slot-specific mass, hydrostatic stability model, or live cargo distribution in the inspected solver. Do not describe those as existing features. The currently exposed load fraction is a useful lab abstraction.

## 3. Proposed three-point buoyancy

### Hull frame and point placement

Use the established coordinates: local +Z toward bow, +X starboard, +Y up, reference waterline y = 0. World heading is clockwise from +Z. Position in metres, time in seconds, mass in kilograms, rotation in radians.

Place three non-collinear sample points on the actual hull waterline footprint: one near the bow centreline and two aft, separated port/starboard. Avoid the extremities of the bowsprit and decorative stern. Author per-hull coordinates in Blender/export metadata, rather than a single world-space triangle. A reversed triangle (two forward, one aft) may be compared if a hull shape warrants it. The proposed placement below is not a recovered earlier decision.

```text
               +Z (bow)
                   A
                  / \
                 /   \
        port B  ------- C starboard (+X)
                  stern
```

A = (0, yA, zF), B = (-b, yB, zAft), C = (+b, yC, zAft), with b > 0 and zF > zAft. All heights/coordinates refer to the same design waterline. More than three samples may remain appropriate for large or unusual hulls; compare against the existing solver instead of assuming fewer points are more accurate.

### Sample and derive attitude

Transform the local horizontal positions by the authoritative/predicted horizontal ship pose. Sample the same time-dependent Gerstner surface as the shader (including the horizontal-displacement convention), at the same time origin and world coordinates. Let hA, hB, hC be the sampled heights minus each point's reference y coordinate.

For the symmetric triangle above, the plane y = h0 + sx*x + sz*z has:

```text
sternMean = (hB + hC) / 2
sx = (hC - hB) / (2*b)
sz = (hA - sternMean) / (zF - zAft)
h0 = sternMean - sz * zAft
wavePitch = atan(sz)
waveRoll  = -atan(sx)  // follow current solver's sign convention
```

Use a general 3×3 plane solve or precomputed coefficients for asymmetric non-collinear samples. Reject invalid/degenerate geometry during asset export and keep a safe level fallback. Verify rotation signs against the rendered hull, not merely the algebra. A positive wave height at the bow must visibly lift the bow. Higher water on starboard must lift the starboard side.

Add mass-dependent draft offset, static cargo trim/list and wind heel separately from the sampled wave plane. Smooth to the resulting target with bounded heave, pitch and roll; do not snap the mesh directly to each wave crest. Use the existing exponential response as the simplest baseline or test a fixed-step second-order damped response. A three-point plane is a geometric approximation, not three literal floatation forces or proof that the hull displaces the correct volume. Short waves can create exaggerated tilt; tune sample geometry, the low-frequency wave component, damping and clamps. Do not let cosmetic wave motion change logical horizontal position.

Compare three versus eight samples under identical wave fields and trajectories. Three points define a plane cheaply, while eight points average more of the hull and can yield smoother contact; the faster option is not necessarily the better-looking one.

## 4. Weight, displacement and draft

Represent the vessel's mass using canonical, validated quantities. Define exactly which permanent equipment, ballast, crew and stores are included in empty/reference mass so that no mass is counted twice.

```text
cargoMassKg = sum(quantity[i] * unitMassKg[i])
cargoVolumeM3 = sum(quantity[i] * unitVolumeM3[i])
totalMassKg = referenceMassKg + additionalCargoKg + additionalStoresKg
              + otherMassNotAlreadyInReferenceKg
weightN = totalMassKg * g
displacedVolumeM3 = totalMassKg / waterDensityKgM3
```

For initial sea-water tuning use g = 9.81 m/s² and density approximately 1,025 kg/m³; use a fixed value across server and client. Floating equilibrium follows Archimedes' principle: buoyancy equals the weight of the displaced water. The increase in draft over a modest load range may be approximated as:

```text
deltaDraftM ≈ deltaMassKg / (waterDensityKgM3 * waterplaneAreaM2)
```

A hull-specific draft/displacement lookup curve is preferable if the effective waterplane area changes considerably with draft; derive or calibrate it using the hull geometry rather than pretend a constant-area formula works for every loading state. The existing linear empty-to-full draft interpolation is a valid cheap first approximation if its endpoints are coherent with mass capacity. Keep it until a better curve is calibrated. For the brig, 120,000 kg additional cargo over 1 m draft change implies an average waterplane area of about 117 m² at the proposed sea-water density; this is a consistency check, not an actual geometry measurement.

Treat the art waterline as a documented reference loading state (currently the visual offset assumes a half-load reference). Compute visual vertical offset as referenceDraftM - currentDraftM, in metres; heavier cargo lowers the hull. Do not apply a load offset twice in the asset and buoyancy solver. Gradually animate loading/unloading only for appearance; the authoritative draft changes when the validated inventory action commits. Check freeboard, deck height, hull shape and grounding thresholds.

Cargo must satisfy both allowed weight and allowed hold volume (or slots with explicit volume). Equal volume of iron and grain need not have equal mass. Do not silently clamp an illegal overweight cargo to full load and allow it aboard. Reject the trade or explicitly design a bounded overload mechanic later. Start without deliberate overloading/capsizing.

## 5. Cargo placement, centre of gravity and stability (proposed extension)

Total mass is not the same thing as weight distribution. An initially centred, secured cargo can be represented with aggregate mass; do not require a manual stowage minigame before the basic economy works. If placement becomes gameplay, use a small fixed set of hold zones with known local coordinates and weight/volume limits (e.g. forward, aft, port, starboard or paired fore/aft bays). Automatically stow cargo safely by default; optional redistribution can be added later. Define stable placement rules and never accept a client-calculated centre of mass.

For each mass element j (reference vessel, fixed equipment, additional stores and cargo in their slots), use position r_j relative to the agreed hull origin:

```text
M = sum(m_j)
CG = sum(m_j * r_j) / M
```

Track transverse (X), vertical (Y) and longitudinal (Z) centre of gravity. Mass high in the vessel reduces stability compared to the same mass stored low, subject to hull hydrostatics. Off-centre horizontal mass creates a restoring-moment equilibrium: bow-heavy ships trim down at the bow, aft-heavy down at the stern, port-heavy list to port, starboard-heavy list to starboard. With a symmetric reference equilibrium and small angles, a mass moment about the reference centreline can be related to heel/trim by the appropriate restoring stiffness:

```text
static moment ≈ M * g * CG_horizontal_offset
restoring stiffness ≈ M * g * GM
small angle ≈ static moment / restoring stiffness
```

Use distinct transverse and longitudinal metacentric heights (GM, measured relative to the current CG), with a calibrated positive stability range. The above is a small-angle approximation, not a large-angle capsize calculation. Apply the correct axis and sign so that the loaded side sinks. Use bounded hull-specific trim/list limits and flag invalid/unstable loads instead of simulating a ship that rolls indefinitely. Do not assume greater mass alone always increases stability or damping; it depends on stowage, hull shape, inertia and waterplane. No dynamic unsecured cargo sliding, flooding or capsize physics is required for the initial experiment.

If a second-order visual response is useful, approximate per-axis dynamics around the target:

```text
m * y'' + c_heave * y' + k_heave * (y - yTarget) = 0
I * angle'' + c_angle * angle' + k_angle * (angle - angleTarget) = 0
```

Here y is heave and angle is pitch or roll. Approximate k_heave from waterplane area (rho*g*A) and angular stiffness from the relevant calibrated GM. Use reference hull inertia plus cargo parallel-axis contributions (sum of mass times squared perpendicular distance from the combined CG); include the reference inertia about its own CG shifted to the combined CG. Added water mass, real damping, cross-coupling and varying immersed geometry are deliberately simplified or omitted. Tune dimensionally consistent damping, fixed timestep/analytic response, bounded catch-up and stable limits. Heavier loads should feel less twitchy where justified by the tuned mass/inertia and restoring coefficients, not simply receive a universal arbitrary rocking multiplier. These equations are alternatives to the current smoothing, not permission to run both as independent force solvers.

## 6. Sailing handling and gameplay consequences

The companion [wind physics specification](wind-physics.md) documents the exact current polar, target-speed, mass-ratio, acceleration, yaw and apparent-wind heel equations; consult both documents when refining cargo-dependent sailing.

Retain the data-driven true-wind polar and existing deterministic fixed-step horizontal simulation. Replace or derive the lab load fraction from validated added cargo mass relative to hull capacity; also account for other non-reference loads consistently if introduced. Compare with empty/reference hull mass, not cargo percentage alone. Calibrate speed/drag, acceleration and deceleration, rudder authority/yaw inertia and wind response per hull. A heavily laden merchant should generally be slower to accelerate and turn under comparable wind and trim; do not equate greater mass with a universal fixed top-speed penalty. Preserve the existing empirical speed/turn curves until a replacement is tested.

Draft affects navigation: a heavily loaded ship may no longer fit a shallow route or approach. Keep gameplay grounding conservative and use authoritative draft (and, if approved, a bounded trim/freeboard allowance); never use cosmetic heave or a graphical water preset to decide whether a ship may cross land. Cargo mass, prices, provisions, route choice and transport cost thus interact without requiring twitch physics. Wakes, bow spray, sail movement, timber sounds and camera motion communicate loading and sea state without affecting outcomes.

## 7. Persistence, networking and interfaces

- Commodity definition: unit mass in kg and a hold-volume/slot requirement; quantities, legal limits and units are server-defined. Hull definition: reference mass, reference loading/waterline, capacity kg and volume, draft curve/empty-loaded endpoints, waterline point metadata and optional calibrated hydrostatic/inertia coefficients.
- Inventory and cargo transfers remain server-validated, atomic and idempotent. Persist inventory quantities (and optional stowage slots) and hull configuration. Derive and version a load summary (total mass, draft, optional balance/CG); do not duplicate divergent mutable totals. Recompute on accepted changes, not every frame.
- For the local ocean lab, the cargo slider can construct synthetic masses and optional slot fixtures. It is not a production authority. In the future PHP/MariaDB backend validate hold mass/volume, placement, draft and relevant movement rules; use shared fixtures to prove PHP/TypeScript parity. Nearby players receive the approved movement/weather state and any small necessary public load/visual summary, not private manifests or wave samples.
- Client renders heave/pitch/roll, wind heel, rigging, wakes, spray and audio. No per-frame network updates, permanent server tick, extra paid VPS or GPU server. Keep one canonical horizontal trajectory, weather revision, lease and scene. Visual quality must never alter authoritative movement, grounding, cargo, rewards or chat proximity.

## 8. Ocean-lab test matrix and decision gate

| Scenario | Required outcome |
| --- | --- |
| Flat water, empty / half / full | Stable pose; heavier ship sits lower by the calibrated draft difference; no unexplained roll or pitch |
| Identical mass, different volume | Same mass-driven response if placement is the same; volume limit remains independent |
| Equal volume of light / dense goods | Correct mass/draft and handling difference; reject overweight cargo |
| Bow / stern load and port / starboard load | Correct direction of trim/list with no runaway angle; centred secured load remains balanced |
| High versus low cargo placement | If stability is modelled, correctly changes CG/restoring response; no arbitrary advantage from storing heavy cargo high |
| Head, beam and quartering waves | Correct direction/phase of heave, pitch, roll; ship follows the same water as shader |
| Calm to rough transition, abrupt cargo change, long frame, reset | Finite bounded response, no popping, sinking through water indefinitely, or numerical explosion |
| Same helm/wind, different mass | Validate acceleration, braking and turning against tuned expectations; draft-dependent shoal access |
| 3 vs 8 points | Compare hull-waterline error, angular jitter, visual quality and CPU time with fixed ship trajectory, seed and clock |
| 30/60 FPS and slow frames; all presets | Stable response with documented tolerance; gameplay state does not vary by render rate or quality |
| Multiplayer integration | No forged load/position, no duplicate cargo, deterministic authoritative movement/draft, no added per-frame network traffic |

Record camera zoom, ship ID, actual mass/CG, sample positions, wave heights, targets, rendered pose, measured frame time and screenshots/video. Test pure TypeScript functions and eventual server parity independently of Babylon. Use the existing [ocean-lab verification skill](../.claude/skills/ocean-lab-verify/SKILL.md) and add a focused cargo/buoyancy fixture as needed. Do not claim a browser performance improvement or choose three points over eight without measurement and playtesting. Adoption of the proposed solver or manual stowage needs a maintainer decision; the current working solver stays intact in the meantime.
