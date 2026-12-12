# Ship buoyancy, weight and cargo physics

**Status:** implemented in the ocean lab. Three-point (tripod) and eight-point (waterplane) buoyancy, mass-aware draft, laden handling, footprint grounding with refloat hysteresis, shallow-water squat and capsule hull contact are in the code and tests; §9 records the measured layout decision. The original three-point design document the maintainer recalls was never found, so this one is a reconstruction. All parameters are tuning defaults to validate on reference hardware.

## 1. Goal

A wooden sailing vessel should feel like a massive object displacing water, not a mesh moving along a blue surface. A loaded trader rides lower, accelerates and turns more slowly, and responds differently to swells. Loading a dense commodity should affect mass independently of how much hold space it occupies. If we model cargo placement, unevenly loaded cargo should change the ship's trim, list and stability. The ship and water should remain visually coherent at every camera zoom.

Use a lightweight arcade-simulation model suitable for the browser and the O2switch-first backend; no server rigid-body loop, GPU physics requirement or full fluid simulation. Keep authoritative horizontal movement and gameplay consequences separate from client-only wave response.

## 2. Current implementation (reference baseline, 7 December 2026)

- [Ocean buoyancy solver](../frontend/packages/ocean/src/buoyancy.ts): a least-squares plane fitted to sampled water heights, with precomputed coefficients for the hull footprint; exponential smoothing of heave, pitch and roll, clamped angles and a separate wind-heel input.
- [Hero merchant visual spec](../frontend/packages/ships/src/specs/hero-merchant.json), [lateen coaster](../frontend/packages/ships/src/specs/lateen-coaster.json) and [three-mast trader](../frontend/packages/ships/src/specs/three-mast-trader.json): each currently exports eight waterline points (four longitudinal stations, paired port/starboard).
- [Portable sailing model](../frontend/packages/sailing-model/src/model.ts): loadFraction in [0,1], hull empty mass and cargo capacity, linear draft interpolation, cargo-dependent target speed, acceleration time and yaw response. Grounding uses the current draft and the world elevation query at the candidate position. This is not a swept, attitude-aware hull collision model.
- [Hero merchant hull tuning](../shared/data/ships/hero-merchant.json) and [sailing-model tests](../frontend/packages/sailing-model/src/model.test.ts): the 30 m × 8 m brig is configured with 160,000 kg empty mass, 120,000 kg cargo capacity, and draft 2.6–3.6 m. Full cargo gives a mass ratio of 1.75 relative to empty. These are tuning data, not verified historical measurements.

The equations at that baseline were approximately (superseded: the laden handling now uses `accelTimeSec × (1 + 0.65(massRatio − 1))` and yaw divisors `1 + 0.27f` and `1 + 0.32f`; see the implemented model further down and [wind physics §7](wind-physics.md)):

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

## 9. Implemented lab model

Sections 2–8 above record the baseline and the maintainer’s proposal. The following sections describe the implementation on this branch. See the [buoyancy solver](../frontend/packages/ocean/src/buoyancy.ts), [hull tuning](../shared/data/ships/hero-merchant.json), [wave phase](../frontend/packages/ocean/src/dispersion.ts) and [contact rules](../frontend/packages/sailing-model/src/contact.ts).

The brig has a 30 m hull. Its bow can touch a bank while the helmsman still sees deep water amidships. The sailing step checks that footprint against chart datum. The renderer separately estimates where the water supports the hull and how quickly the hull can follow it. All coefficients below are lab tuning defaults. The hulls have no surveyed lines, inclining tests or measured periods.

### Three points and their weights

Look down on the ship, with +z towards the bow and +x to starboard. A tripod takes one height at the bow and one on each aft quarter. The difference between the quarters gives roll. The difference between the bow and the average of the quarters gives pitch. Three non-collinear points define a plane exactly. Changing positive weights on just three points cannot change that plane. A short crest under a single quarter can therefore rock the whole ship.

![Buoyancy sample geometry](diagrams/buoyancy-geometry.svg)

*The brig's tripod and eight-point waterplane with weights, the attitude signs, the half-load reference waterline and the laden draft drop.*

The three current Blender exports supply four pairs of local waterline points. The default player brig uses all eight on every quality setting. The coaster and three-master use the tripod on low quality and eight points on medium and high, including when selected as the player hull. Each hull JSON specifies its tripod points and the qualities that select them. The tripod uses the midpoint of the forward export pair and the aft pair. A quality switch keeps the mode velocities and hull inertia. The lab control setBuoyancyLayout can override the player layout for comparisons. This costs eight inverse surface queries per hull pose, compared with three for the tripod. It samples both sides at both ends and puts more of the support amidships. The short-wave test compares heave over a phase sweep, alongside an exact tilted-plane test for both layouts. With 1 m amplitude, wavelengths 5–12 m, 12 headings and 12 phases, the representative brig fixture gives 0.378 m RMS heave for the tripod and 0.263 m for eight points, before damping. This is a sampling comparison. Graphics quality changes mesh detail independently.

Each station owns the strip between the midpoints to its neighbours, extending to the hull ends at ±L/2. Approximate the strip area by its length times its local waterline width (twice the largest absolute transverse coordinate). Split it equally between the points at that station. Normalise these tributary areas to weights w summing to one. The brig’s four pairs carry 15.9%, 35.3%, 38.3% and 10.5%, from stern to bow. The fit minimises Σ wᵢ(yᵢ − H − b xᵢ − c zᵢ)². With rows Xᵢ = [1,xᵢ,zᵢ], its solution is (XᵀWX)⁻¹XᵀWy. Precompute the three rows multiplying the heights. At rest the targets are H, atan(c) bow up, and −atan(b) starboard down. Subtract each point's reference height before fitting. The rig's y=0 is the half-load waterline.

Cargo presses down independently of the upward waterplane support. Hull data assign longitudinal mass shares to stern, midships and bow at −0.35L, 0 and +0.35L. They set the centre of mass, pitch inertia and static trim moment. Side-to-side load is balanced. No different cargo weight is applied to an identical wave merely because a hold is full. For cargo fraction f, draft D = Dempty + f(Dfull − Dempty). The visual waterline offset is (0.5 − f)(Dfull − Dempty). Exported point coordinates remain the source of the shape. A future exporter could supply measured strip areas in the visual spec.

### Mass, stiffness and response

Use seawater density ρ = 1025 kg/m³ and gravity g = 9.81 m/s². Infer the effective waterplane area A = cargoCapacity / [ρ(Dfull − Dempty)] so a tonne added produces the same sinkage in both models. M is empty mass plus cargo. The pitch waterplane moment Iwp = A Σ wᵢ(zᵢ − z̄)². Approximate the rigid pitch moment Ip from the three longitudinal mass stations about their combined centre, including the finite size of each hold. Evaluate static cargo trim about the half-load reference. Empty hulls and fully laden hulls use the same local waterplane approximation.

| Motion | Undamped natural period | Damping ratio |
| --- | --- | --- |
| Heave | 2π √(addedMassFactor M / ρgA) | 0.48 |
| Pitch | 2π √(addedMassFactor Ip / ρgIwp) | 0.59 |
| Roll | 2π kroll / √(g GM), with kroll = 0.36 beam | 0.44 |

Hull JSON sets the effective added mass factor and metacentric height GM. The roll approximation reduces GM as the laden hull's effective inertia grows. Cargo increases heave and pitch inertia too. Empty mass shares are 25/50/25% and synthetic cargo shares are 22.5/55/22.5%, aft to forward. This centres the slider cargo in both horizontal axes. Each station contributes mᵢ[(0.10L)² + (zᵢ − zCG)² + (yᵢ − yCG)²] to Ip. The lab computes draft from cargo kg and inferred waterplane area. The pure cargoHydrostatics function also accepts discrete mass positions. It computes the combined CG and uses −Mg·zCG/(ρgIwp) for bow-up trim and xCG/GM for starboard-down list. Clamp static trim to ±0.10 rad and static list to ±0.18 rad. Raising the combined CG reduces GM. Reject negative or nonfinite mass, overweight totals and nonpositive GM. The slider uses secured cargo centred at the equilibrium CG height. Hold zones, volume enforcement, inventory persistence and a stowage UI remain proposals.

| Hull | Heave, empty → full (s) | Pitch (s) | Roll (s) |
| --- | --- | --- | --- |
| Lateen coaster | 1.98 → 2.63 | 2.04 → 2.67 | 3.75 → 4.99 |
| Three-masted trader | 2.75 → 3.57 | 2.84 → 3.62 | 5.56 → 7.23 |
| Merchant brig | 2.93 → 3.88 | 3.03 → 3.93 | 5.64 → 7.46 |

These are small-angle, uncoupled modes. Wind pressure adds the existing apparent-wind heel. Squat lowers the waterline in shallow water under way and adds a small stern-down trim. Targets and motion are bounded to 5 m wave heave, 0.27 rad pitch and 0.46 rad roll. Integrate q″ + 2ζωq′ + ω²(q−target) = 0 using the exact damped solution over each held-target frame (ω=2π/T). Discard time above 0.1 s on a frame gap. Retain velocity across weather changes. With still water and steady wind the hull settles.

Under way, a signed lateral acceleration estimate `speed × yaw rate` adds outward heel. The roll target subtracts `atan(acceleration × 0.5 × draft / (g × GM))`, limited to ±0.105 rad. This represents a transverse water force acting below the centre of mass. It uses the current load and the existing damped roll response. Grounded hulls omit the turn term. It has no effect on heading, speed or damage.

The 12 December revision blends 52% of the natural heave response with 48% of a faster lift response to the same sampled waterplane. Lift has 0.22 times the heave period and a damping ratio of 0.92. Both periods scale with load. This is a visual approximation of support from rising water. Both modes reset together on contact with the bed. The stronger pitch and roll damping above limits abrupt changes of attitude.

A flat reference keel at half-load draft defines the cosmetic bottom limit. Test the pitched and rolled keel under the footprint, lift the rendered hull just enough to clear the highest contact and cancel downward velocity there. A bed within 0.12 m of the static keel can support the ship through a passing crest. A wall alongside deep water cannot pull the ship down to the sea floor. This contact influences only the rendered pose.

### Crossing a shoal

An incident wave retains its frequency ω. At depth h its wave number k solves ω² = g k tanh(kh), giving a shorter wavelength 2π/k inshore. Precompute a phase correction along each fixed propagation direction across a static 257 × 257 regional grid (31.25 m spacing here). Cap the dispersion depth at a minimum of 0.5 m and restart lost incident waves beyond dry cells. Integrate (k−kdeep) along the incoming ray and interpolate neighbouring rays. A quadratic B-spline over nine atlas nodes gives continuous phase and phase gradient at cell boundaries. Add that correction to the original deep-water phase. This keeps phase continuous across cells and through time, including clock rebases. Multiplying a changing local k by an absolute map position would introduce arbitrary phase gradients. Rays travel straight. Diffraction, reflected waves and refraction around headlands remain outside the lab model.

Each swell band adds a second harmonic with coefficient `min(0.16, amplitude × deep wave number)`. Subtracting the mean of the squared sine and normalising variance yields narrower crests and broader troughs. Both the inverse sampler and shader differentiate that profile and fade its harmonic at the same projected mesh spacing.

The phase atlas also stores coastal shelter. At each post sample 16 bearings for land at 45, 105, 210 and 340 m. The first obstruction along each bearing contributes less with distance. Four neighbouring values fit in one unused wind-sea texel. The CPU and GPU interpolate the same values. Shelter reduces swell amplitude by at most 70% and wind waves by 62% of that reduction. Directional diffraction and local wind shadows remain outside this approximation.

Use the shallow-water energy-flux approximation (Green's law, amplitude proportional to h⁻¹ᐟ⁴) starting at 8 m depth, with gain capped at 1.7. Cap total half-height at 0.39h and limit each component’s local amplitude times phase gradient to 0.32 or its existing deep-water steepness, whichever is larger. Surface normals include the phase gradient and approximate the local amplitude as constant. Energy removed by the breaker limit feeds crest foam. CPU and vertex shader sample the same elevation grid, phase grid, coordinates and band parameters. The seabed beneath the displayed ship comes from the full-resolution world query.

### Horizontal contact at 30 Hz

At each candidate pose sample bow, stern, centre, shoulders and sides. Clearance is the shallowest sampled depth minus draft and speed squat. Squat scales with speed squared, increasing in confined water and bounded to a fraction of draft. Reduce target speed over the final two drafts of clearance. Use squat = min(0.18D, 0.12v²/g × clamp(2D/h, 0, 1.5)). The speed multiplier rises linearly from 0.32 to 1 over the last two drafts of effective clearance.

The scrape flag starts below 0.12 m of effective clearance. Where squat presses a moving keel into the bed, speed falls by up to `clamp(−4 × clearance, 0, 2) × dt` m/s each tick. Positive clearance still permits travel over a shallow shelf. Static draft limits the footprint at a bank or a rock. A head-on impact stops the hull. A glancing impact can retain alongshore travel, with reduced yaw and braking of 0.25 m/s² plus the candidate pose’s penetration drag. Sliding speed can reach zero under full sail.

Once stopped against the bed, the hull stays grounded until **all footprint probes have at least 0.25 m of clearance after squat**. A pivot beside a vertical face can briefly put every probe in deep water. Before refloating, check that a footprint half a beam ahead on the new heading also clears static draft (4 m ahead for the brig). The 0.32 rudder-authority floor lets the player pivot. Inside the release band, the hull can rotate and work towards deeper water while the aground warning stays on. Continued pressure into a shoaling bank holds the ship at rest. Loading in place can also put the keel below the bed, so the solver accepts incremental improvements in depth on the way out. A solid pier can block rotation while the ship advances on its previous heading. Pier contact reports a scrape and measures grounding against the actual seabed. These distances and braking rates are lab tuning defaults.

Each hull supplies a capsule length and radius. Use the two segment normals and the endpoint-to-endpoint directions as separating axes, expanding both segments by their hull radii. Resolve intersecting pairs in stable vessel-ID order, with up to four passes for multiple contacts after all ships take the same fixed step. Separate along the contact normal, reduce closing speed and yaw, and check the shore before moving a hull. The current smallest diameter is 4.7 m. Two coasters meeting head-on at 7.9 m/s each close by at most 2.27 m per tick at 30 Hz, including the 4.3× voyage scale. This envelope matters for discrete collision. Tests run a head-on encounter starting outside contact. Tighter future obstacles or faster ships will need swept tests.

The lab exposes contact transitions with a sequence number for sound, camera and HUD consumers. Damage belongs to the future server. Horizontal movement, grounding and ship contacts live in the pure, PHP-portable sailing model and read only WorldQuery for terrain. The lab drives those rules locally for the player and NPCs. Wave phase, buoyancy and contact effects stay on the client. No per-frame network or database work is needed. **Decided (2026-12-07, panel 3–0):** player ships pass through each other everywhere, with a visual fade where they overlap; NPC and terrain contact stay as implemented. See [decisions](decisions.md).

### Verification and limits

Vitest covers area normalisation, plane and tripod recovery, short-wave aliasing, free-decay period, calm settling, cargo, frame gaps, seabed support, dispersion, amplitude, shoreline approach, glancing contact, refloat and symmetric hull contact. WebGL transform feedback compares the shader with inverse CPU samples. Browser journeys exercise a real coast, shoal slowdown and NPC collision. Controlled shore, sea-state and cargo captures show the visual result. Headless checks establish correctness only. A maintainer still needs to measure frame times on reference hardware. Discrete footprint samples and a regional phase grid cannot resolve structures narrower than their spacing.

With the wind, rig and navigation changes through 761d875 integrated, npm run check passed 140 Vitest cases, lint, formatting and type checking. The production build passed. All 20 browser journeys, the smoke and health checks, and both capture checks passed. Across 144 live WebGL transform-feedback comparisons, including shoaling and breaking water, the largest height difference was 0.404 mm (rounded up) and the largest normal-vector difference was 0.000186. The paused storm rendered identically after WebGL context restoration. [Wave and buoyancy fixtures](../frontend/packages/ocean/src/physics.test.ts) · [Terrain and hull contact fixtures](../frontend/packages/sailing-model/src/model.test.ts) · [WebGL probe](../frontend/packages/ocean/tests/webgl.js) · [Browser journeys](../frontend/e2e/journeys.spec.ts)

### Sampling comparison protocol

Use the same code revision for both layouts. The comparison replays 900 steps at 30 Hz, seed 1805, a half-loaded hull and storm waves on a gently sloping 12 m shoal. The trajectory turns at 0.05 rad/s and advances at 2.5 m/s. Discard the first four seconds of pose error to allow the springs to settle. Measure RMS vertical hull-to-water error at 24 independent waterline positions and RMS combined pitch/roll angular acceleration as a jitter proxy. Use seven alternating pairs of warmed CPU timings per hull, including wave sampling, spring response and keel checks. The timed interval excludes recording validation samples and rendering. Choose the waterplane layout for the player unless the tripod is within 5% on both pose metrics. Consider the tripod for low-detail traffic if its error and jitter are within 15% and the timing ranges separate. Timing differences smaller than the run-to-run spread are inconclusive. These decision tolerances are lab defaults.

### Measured layout decision

| Half-loaded hull | Points | RMS waterline error (m) | Angular acceleration RMS (°/s²) | CPU µs/pose, median [min–max] |
| --- | ---: | ---: | ---: | ---: |
| lateen-coaster | 3 | 1.163 | 81.9 | 72.1 [64.9–92.3] |
| lateen-coaster | 8 | 1.292 | 75.8 | 188.3 [176.1–253.9] |
| hero-merchant | 3 | 1.469 | 17.0 | 93.8 [87.3–97.7] |
| hero-merchant | 8 | 1.377 | 16.4 | 240.2 [213.2–276.3] |
| three-mast-trader | 3 | 1.456 | 21.1 | 82.3 [60.4–89.8] |
| three-mast-trader | 8 | 1.410 | 23.3 | 213.4 [183.3–226.9] |

The brig’s tripod increased RMS waterline error by 6.7%, above the 5% player tolerance. Keep the eight-point player fit. For the coaster and three-master the tripod met both low-detail tolerances and the timing ranges were disjoint. Use it for low-quality traffic, retaining eight points for medium and high. The metre-scale storm errors include the lag of a massive hull and the inability of a single rigid plane to follow every crest. They are separate from the submillimetre CPU/shader sampling error.

The timing run used Node 24.19.0 on an i7-10750H, without Babylon rendering. One separate CPU profile put most solver samples in ray-atlas interpolation and inverse wave queries. The captures use zoom 0.22 and include the two player layouts at identical storm time and helm. Reference-device browser frame costs and subjective approval still need a human sail. Keep the current hull coefficients provisional. The JSON includes every timing, mass, CG, support coordinates, sampled heights, plane target and rendered pose at t = 55 s. Reproduce from frontend with node packages/ocean/tests/compareBuoyancy.js. [Raw comparison](provenance/buoyancy-comparison.json)

### Storm replay, 12 December 2026

The same 900-step replay with eight waterline samples measured the combined effect of the revised spectrum, lift response and angular damping against commit `66fc810`. The table uses the last 780 steps. These errors describe how well a rigid hull follows a changing sea on one route.

| Hull | Previous waterline RMS (m) | Revised waterline RMS (m) | Previous angular acceleration RMS (°/s²) | Revised angular acceleration RMS (°/s²) |
| --- | ---: | ---: | ---: | ---: |
| Lateen coaster | 0.885 | 0.684 | 47.09 | 32.38 |
| Merchant brig | 1.129 | 0.963 | 13.99 | 11.08 |
| Three-mast trader | 1.104 | 0.919 | 16.92 | 13.24 |

The separate WebGL 2 probe on Chromium SwiftShader compared 600 GPU samples against the inverse CPU surface. The largest analytic height difference was 0.333 mm. Interpolation over the rendered triangles adds a separate error. The results describe surface agreement and hull motion only.

### Loaded waterline and handling

Include the [demo trading circuit](gameplay-demo.md#a-repeatable-trading-voyage) alongside the extreme-load trials. On the 120 t brig, 100 olive oil jars load 6 t (5%) and 100 grain sacks load 5 t (4.17%). The lab derives load from the hold unless a manual override is active. Check draft, route warnings and acceleration after buying, selling and reloading. Use full-load fixtures to check effects that a starting purse rarely exposes.

The player's slider and the NPC fleet feed the same hull mass into the same draft, propulsion, rudder and visual equations. The hull’s true-wind polar also determines the recommended close-hauled course for the player’s waypoint assist and NPC helms. See [wind physics](wind-physics.md#4-points-of-sail-and-hull-polars). The lab accepts hull=hero-merchant, lateen-coaster or three-mast-trader to change the player vessel and trafficLoad=0…1 to change fleet load at startup. Traffic defaults to 60% cargo. The 16 m coaster accelerates fastest, turns tightest and sheds speed quickest when furling. It also sails closest to the wind. The 27 m trader sits between the coaster and the 30 m brig for acceleration, cruising speed and helm response on a beam reach. The trader retains its wider no-go sector and favours broad reaches. The brig carries the most cargo. The shipyard lists each undamaged, empty hull’s peak speed and turn rate. The [shared hull definitions](../shared/data/ships) drive both helms and the offline PHP replay.

Apply the cargo speed multiplier R⁻⁰·²² after the polar speed cap, where R is total mass divided by empty mass. This preserves the load penalty when a strong wind would otherwise drive both loads into the same cap. The acceleration time factor is 1 + 0.65(R−1). At load fraction f, divide the commanded yaw rate by 1 + 0.27f and yaw acceleration by 1 + 0.32f. Rudder authority also depends on current speed.

Measured from the production 30 Hz sailing step in deep water. Both loads start from rest at heading north with full sail, a 12 m/s westerly beam wind and clear water. Read speed at ten seconds and after ten minutes, then hold full starboard rudder in that same fixed wind. Interpolate the time of the first 90° turn. Tactical diameter is the cross-track distance from the entry position at 180° heading change. Each value pair runs from empty to full.

| Hull | Draft (m) | Speed at 10 s (kn) | Steady speed (kn) | Speed loss | Time to 90° (s) | Tactical diameter (m) |
| --- | --- | --- | --- | ---: | --- | --- |
| Two-masted merchant brig | 2.6 → 3.6 | 11.16 → 8.61 | 12.44 → 11.00 | 11.6% | 6.1 → 7.6 | 62.0 → 69.5 |
| Lateen coaster | 1.3 → 1.9 | 15.00 → 12.44 | 15.36 → 13.54 | 11.8% | 3.5 → 4.4 | 43.8 → 48.9 |
| Three-masted trader | 2.1 → 2.8 | 12.73 → 10.29 | 13.61 → 12.12 | 10.9% | 4.9 → 6.1 | 54.3 → 61.3 |

The close-zoom capture uses the same camera, heading, wave phase and furled sails for each stationary pair. Its labels report the in-browser acceleration and turn trials for the pictured load. [Portable handling tests](../frontend/packages/sailing-model/src/model.test.ts)

Before the December 9 handling change, the browser recorded the rendered Babylon heave difference as 1.00 m on the brig, 0.60 m on the coaster and 0.70 m on the trader. Browser turn diameters agreed with the 30 Hz pure-function trials within 0.1 m. The browser samples turn positions once per second and interpolates heading crossings. [Six browser tracks and measurements](provenance/load-trials.json)

### Public playtest handling trials

The first playtest revision, `fae2164`, brought the following changes. At an 18 kn steady northerly, the half-loaded brig made 80% of its broad-reach cruising speed in 8.83 s, down from 40.07 s. The opening 020° coastward course had a 13 kn wind from 260°. On that broad reach the brig settles at 5.45 kn reefed and 9.09 kn under full sail. The speed trials use the Breeze sea preset and steady gameplay wind.

Each pair below reads **before → after**, with the public-demo revision `9322cfb` as the baseline. Speed trials start from rest on a fixed heading. Turn and stopping trials each start from the same settled course after 300 s in deep water. Turn times are the first 30 Hz tick past 90° and 180° under full starboard helm in the original wind. The stopping trial holds course under bare poles to 0.2 kn. Head to wind has no cruising turn because the ship starts at rest.

| Initial point of sail, 18 kn wind | Speed at 10 s (kn) | Speed at 30 s (kn) | 90° (s) | 180° (s) | Furl to 0.2 kn (m) |
| --- | ---: | ---: | ---: | ---: | ---: |
| Head to wind, 0° | 0.0 → 0.0 | 0.0 → 0.0 | — | — | 0.0 → 0.0 |
| Close-hauled, 50° | 1.5 → 3.9 | 3.3 → 4.7 | 27.3 → 10.1 | 52.0 → 19.2 | 68.7 → 37.2 |
| Close reach, 70° | 2.4 → 6.4 | 5.1 → 7.7 | 27.1 → 9.8 | 51.8 → 18.9 | 108.2 → 62.2 |
| Beam reach, 90° | 2.9 → 9.2 | 6.1 → 10.9 | 27.1 → 9.8 | 51.8 → 18.9 | 130.9 → 89.0 |
| Broad reach, 120° | 3.1 → 9.7 | 6.5 → 11.6 | 27.1 → 9.8 | 51.8 → 18.9 | 138.6 → 94.7 |
| Run, 180° | 2.1 → 7.7 | 4.5 → 9.2 | 27.1 → 9.8 | 51.8 → 18.9 | 94.8 → 75.0 |

The brig's empty-hull time constants are 4.4 s to gather way and 13 s to shed it. Both scale with cargo mass. The difference lets the brig carry its bow through a tack after sail drive falls to zero. At the new broad-reach cruise a 24 s foam trail covers about 143 m, and the 58 s submerged bubbles cover about 346 m. Wake brightness and the bow wave now respond up to 6 m/s. The chase camera starts 71 m from the brig, down from 112 m, with a fixed 0.8 rad vertical field of view. World-space water detail passes at actual ship speed. The HUD reads interpolated speed at 10 Hz with no additional smoothing.

The shoal warning samples ahead from the bow at intervals of at most one beam. The horizon is the greater of 80 m from the centre or 15 s of travel beyond the bow. At 11.6 kn on the Cala Velastra approach, the HUD warned 17 s before grounding. The first sampled scrape preceded grounding by 1 s, and the brig refloated once after turning away.

The ambient traffic uses the same polars and yaw response. In one-hour navigation replays, each of the four seeded routes stayed afloat in a 13 kn wind from 260° and in 18 kn winds from 260°, 315° and 000°. The trial checked for grounding on each 30 Hz tick, with routes run independently at the fleet’s default 60% cargo. The separate browser collision journey covers ship-to-ship contact.

The first-playtest table can be replayed at `fae2164` with the verification skill’s `lab-eval.sh` and its `evals/handling.js` body. Run `node tools/sailing/check-parity.mjs` from the repository root with frontend dependencies installed and PHP on the path. The original replay compared speed, yaw, heading and position across all three hulls at empty, half and full cargo for 108 deep-water checkpoints.

### Voyage time scale

The HUD reports sailing speed through the water. Use that speed for the polar, apparent wind, cargo response, keel squat and bow foam. To advance the ship on the chart each fixed tick, multiply sailing speed by the voyage scale. In open water the scale is 4.3× on a steady heading. As actual yaw approaches the hull's loaded cruising yaw limit, a smoothstep brings the scale down to 1.35×. That keeps the turning circle navigable. A scraping or grounded hull works free at 1× using the existing footprint and 0.25 m refloat clearance. Both helms use this step. [Shared voyage data](../shared/data/sailing/voyage.json) · [TypeScript movement](../frontend/packages/sailing-model/src/model.ts) · [PHP replay](../tools/sailing/deep-water.php)

The table compares the first playtest fix at `19caaf1` with the voyage tuning. Both trials use the half-loaded brig under full sail in Breeze at 30 Hz. Ground speed is measured from successive positions on a settled broad reach. Each turn or furl starts from that cruise. Diameter is the displacement perpendicular to the entry course on completing 180°. Stopping distance ends at 0.2 kn. The crossing starts at rest at (0, −1470), points at the chart mark for Cala Velastra (125, 190) and ends at the first grounded footprint, about 1,567 m later.

| Measurement | 13 kn wind, before → after | 18 kn wind, before → after |
| --- | ---: | ---: |
| Broad-reach ground speed (m/s) | 4.68 → 20.08 | 5.97 → 25.66 |
| Broad-reach HUD speed (kn) | 9.1 → 9.1 | 11.6 → 11.6 |
| Spawn to Cala shore (s) | 366.6 → 84.0 | 268.6 → 67.0 |
| From rest to 80% cruise (s) | 8.8 → 8.8 | 8.8 → 8.8 |
| Full rudder to 90° (s) | 9.8 → 6.9 | 9.8 → 6.9 |
| Full rudder to 180° (s) | 18.9 → 13.2 | 18.9 → 13.2 |
| Tactical diameter (m) | 51.6 → 49.2 | 67.6 → 64.2 |
| Furl to 0.2 kn (m) | 73.9 → 126.7 | 94.7 → 162.7 |

The two opening headings are 020° and 004°. The opening breeze rotates from 260° to 244° to keep the initial point of sail. With wind held at the old 260° on the identical Cala bearing, compression alone reduces the 13 kn crossing from 366.6 to 89.6 s. At the new default, the browser clocked 84 s to the shore and 15 s between the shoal warning and grounding. The shoal warning samples one beam apart along 15 s of straight-line ground travel beyond the bow, with an 80 m minimum reach from the centre.

Furling reduces the hull’s coast time constant to 40%. A ship crossing the wind with sails set still carries its prior momentum. The pilot rounds intermediate marks within two seconds of ground travel plus the bow, bounded to 35–75 m, and keeps the sail plan. For the last mark it uses the [loaded hull’s coasting distance](wind-physics.md#9-tacking-navigation-and-waypoints) to furl in advance. Hazard forecasts sample the turning footprint at intervals of at most half a beam. At the default scale a tack normally needs 14 s of dwell and 80% recovered speed. In the [850 m upwind browser journey](../frontend/e2e/journeys-wind.spec.ts), the brig changed tack at 64 s and stopped 0.17 m from the mark at 157 s with no grounding. In one-hour navigation replays, the four seeded NPC routes completed legs without grounding under 13 and 18 kn winds from both 244° and 260°, 18 kn winds from 000° and 315°, and 22 kn winds from 045°, 090°, 135°, 180°, 225° and 270°.

Wake sampling, foam lifetime and bubble lifetime shorten in proportion to the straight-line scale. At 11.6 kn this gives about 143 m of surface foam (5.6 s) and 346 m of bubbles (13.5 s). The bow foam reads sailing speed. The camera tracks the interpolated horizontal position directly while smoothing heave and orbit separately. The fixed field of view is 0.8 rad.

To repeat the sea measurements, run the verification skill’s `lab-eval.sh` with its `evals/handling.js` body and a query of `paused=1&quality=low&windKn=13` or `windKn=18`. Use the 120° row. For the crossing, run the browser journey matching `opening full-sail passage`.

### Anchoring

Press **X** or the **Anchor** helm button to drop or weigh. The shared model samples the seabed at the bow when it receives the order. The cable reaches 40 m, inclusive. A refusal reports the measured depth and preserves the sail plan and waypoint. The opening anchorage trial refuses the 80 m spawn and accepts the coastal water near Cala Velastra. [Shared anchor data](../shared/data/sailing/anchor.json)

A successful drop stores the seabed point and the setting phase in the ship’s horizontal state. The sails furl and the pilot relinquishes the helm. While the anchor sets, the brig keeps some way. A half-loaded brig entering at 6 m/s in Force 6 stopped in 4.10 s over 52.6 chart metres. As it settles, the wind turns the bow toward the wind source at up to 0.06 rad/s. The centre settles one hull length downwind. The cable bounds the swing to two lengths, or 60 m for the brig. The usual seabed footprint and hull contact checks still run, and the renderer continues to sample wave heave. [Anchor movement](../frontend/packages/sailing-model/src/anchor.ts)

While weighing, the ship remains tethered for four seconds of fixed-step time. Repeating the order preserves the timer. Sail orders are ignored throughout setting, holding and weighing. On release the sails remain furled until the captain raises them. An absent anchor field means the ship is free. An earlier replay compared 297 PHP and TypeScript checkpoints, including drop refusal, setting, a shift of wind while holding, weighing and release. The ten-minute Force 6 trial shifts the wind from north to west after five minutes and checks the swinging circle every tick. [Model trials](../frontend/packages/sailing-model/src/anchor.test.ts) · [Parity replay](../tools/sailing/check-parity.mjs)

In the Cala browser journey the brig entered the anchorage at 8 kn in a 25 kn northerly. Across 120 stepped seconds its centre stayed within 30.0 m of the drop point and the hull settled head to wind at zero knots. After weighing, it reached 7.61 kn in ten seconds on reefed sails in a westerly beam wind.

### Local contact feedback

The lab takes a short history of contact events after the normal traffic and seabed checks. [Contact motion](../frontend/apps/ocean-lab/src/contactMotion.ts) blends up to eight decaying offsets over four simulated seconds. The offsets depend on the player’s approach speed and the side of contact. The speed is a local visual approximation. Repeated contacts overlap, and refloating lets the previous motion finish. The additional displacement stays below 0.12 m of heave, 0.085 rad of roll and 0.055 rad of pitch. These are tuning limits on the added effect alone.

Reduced motion suppresses these offsets. The HUD still reports contact. The response never enters the horizontal simulation, checkpoint, docking checks or cargo state. A future client must reconcile predicted contacts against the server before showing persistent consequences.
