# How a ship rides a wave and finds the bottom

The brig has a 30 m hull. Its bow can touch a bank while the helmsman still sees deep water amidships. The sailing step checks that footprint against chart datum. The renderer separately estimates where the water supports the hull and how quickly the hull can follow it. All coefficients below are lab tuning defaults. The hulls have no surveyed lines, inclining tests or measured periods.

## Three points and their weights

Look down on the ship, with +z towards the bow and +x to starboard. A tripod takes one height at the bow and one on each aft quarter. The difference between the quarters gives roll. The difference between the bow and the average of the quarters gives pitch. Three non-collinear points define a plane exactly. Changing positive weights on just three points cannot change that plane. A short crest under a single quarter can therefore rock the whole ship.

The three current Blender exports supply four pairs of local waterline points. We use all eight on every quality setting. This costs eight inverse surface queries per hull pose, compared with three for the tripod. It samples both sides at both ends and puts more of the support amidships. The short-wave test compares heave over a phase sweep, alongside an exact tilted-plane test for both layouts. Graphics quality changes mesh detail independently.

Each station owns the strip between the midpoints to its neighbours, extending to the hull ends at ±L/2. Approximate the strip area by its length times its local waterline width (twice the largest absolute transverse coordinate). Split it equally between the points at that station. Normalise these tributary areas to weights w summing to one. The fit minimises Σ wᵢ(yᵢ − H − b xᵢ − c zᵢ)². With rows Xᵢ = [1,xᵢ,zᵢ], its solution is (XᵀWX)⁻¹XᵀWy. Precompute the three rows multiplying the heights. At rest the targets are H, atan(c) bow up, and −atan(b) starboard down. Subtract each point's reference height before fitting. The rig's y=0 is the half-load waterline.

Cargo presses down independently of the upward waterplane support. Hull data assign longitudinal mass shares to stern, midships and bow at −0.35L, 0 and +0.35L. They set the centre of mass, pitch inertia and static trim moment. Side-to-side load is balanced. No different cargo weight is applied to an identical wave merely because a hold is full. For cargo fraction f, draft D = Dempty + f(Dfull − Dempty). The visual waterline offset is (0.5 − f)(Dfull − Dempty). Exported point coordinates remain the source of the shape. A future exporter could supply measured strip areas in the visual spec.

## Mass, stiffness and response

Use seawater density ρ = 1025 kg/m³ and gravity g = 9.81 m/s². Infer the effective waterplane area A = cargoCapacity / [ρ(Dfull − Dempty)] so a tonne added produces the same sinkage in both models. M is empty mass plus cargo. The pitch waterplane moment Iwp = A Σ wᵢ(zᵢ − z̄)². Approximate the rigid pitch moment Ip from the three longitudinal mass stations about their combined centre, including the finite size of each hold. Evaluate static cargo trim about the half-load reference. Empty hulls and fully laden hulls use the same local waterplane approximation.

| Motion | Undamped natural period | Damping ratio |
| --- | --- | --- |
| Heave | 2π √(addedMassFactor M / ρgA) | 0.48 |
| Pitch | 2π √(addedMassFactor Ip / ρgIwp) | 0.45 |
| Roll | 2π kroll / √(g GM), with kroll = 0.36 beam | 0.32 |

Hull JSON sets the effective added mass factor and metacentric height GM. The roll approximation reduces GM as the laden hull's effective inertia grows. Cargo increases heave and pitch inertia too. These are small-angle, uncoupled modes. Wind pressure adds the existing apparent-wind heel. Squat lowers the waterline in shallow water under way and adds a small stern-down trim. Targets and motion are bounded to 5 m wave heave, 0.27 rad pitch and 0.46 rad roll. Integrate q″ + 2ζωq′ + ω²(q−target) = 0 using the exact damped solution over each held-target frame (ω=2π/T). Discard time above 0.1 s on a frame gap. Retain velocity across weather changes. With still water and steady wind the hull settles.

A flat reference keel at half-load draft defines the cosmetic bottom limit. Test the pitched and rolled keel under the footprint, lift the rendered hull just enough to clear the highest contact and cancel downward velocity there. A hard grounding supports the ship on the bed while the waves pass. This contact influences only the rendered pose.

## Crossing a shoal

An incident wave retains its frequency ω. At depth h its wave number k solves ω² = g k tanh(kh), giving a shorter wavelength 2π/k inshore. Precompute a phase correction along each fixed propagation direction across a static regional grid. Integrate (k−kdeep) along the incoming ray and interpolate neighbouring rays and grid samples. Add that correction to the original deep-water phase. This keeps phase continuous across cells and through time, including clock rebases. Multiplying a changing local k by an absolute map position would introduce arbitrary phase gradients. Rays travel straight. The lab does not model diffraction, reflected waves or bending rays around headlands.

Use the shallow-water energy-flux approximation (Green's law, amplitude proportional to h⁻¹ᐟ⁴) from the onset of shallow water, with bounded gain. Cap total half-height at 0.39h and limit component steepness. Energy removed by the breaker limit feeds crest foam. CPU and vertex shader sample the same elevation grid, phase grid, coordinates and band parameters. The seabed beneath the displayed ship comes from the full-resolution world query.

## Horizontal contact at 30 Hz

At each candidate pose sample bow, stern, centre, shoulders and sides. Clearance is the shallowest sampled depth minus draft and speed squat. Squat scales with speed squared, increasing in confined water and bounded to a fraction of draft. Reduce target speed over the final two drafts of clearance. Near keel contact add scraping drag. If the proposed footprint crosses the bed, retain safe travel, remove motion into the bank, and try the alongshore component with reduced yaw. A head-on contact stops. Turning away and moving towards deeper clearance refloats the hull, including after loading aground. The same test applies to rocks represented in the height field. An optional WorldQuery obstruction elevation lets a future pier raise the effective bed under its footprint.

Each hull supplies a capsule length and radius. Test closest points on oriented centre segments plus the two radii. Resolve intersecting pairs in stable vessel order after all ships take the same fixed step. Separate along the contact normal, reduce closing speed and yaw, and check the shore before moving a hull. The current smallest diameter is 4.7 m. At two opposing maximum speeds of 5.6 m/s the relative advance per tick is under 0.38 m. This envelope matters for discrete collision. Tests run a head-on encounter starting outside contact. Tighter future obstacles or faster ships will need swept tests.

The lab exposes contact transitions with a sequence number for sound, camera and HUD consumers. Damage belongs to the future server. Horizontal movement, grounding and ship contacts live in the pure, PHP-portable sailing model and read only WorldQuery for terrain. The lab drives those rules locally for the player and NPCs. Wave phase, buoyancy and contact effects stay on the client. No per-frame network or database work is needed. **Maintainer decision:** should two player ships collide, ghost through one another or use soft avoidance?

## Verification and limits

Vitest covers area normalisation, plane and tripod recovery, short-wave aliasing, free-decay period, calm settling, cargo, frame gaps, seabed support, dispersion, amplitude, shoreline approach, glancing contact, refloat and symmetric hull contact. WebGL transform feedback compares the shader with inverse CPU samples. Browser journeys exercise a real coast, shoal slowdown and NPC collision. Controlled shore, sea-state and cargo captures show the visual result. Headless checks establish correctness only. A maintainer still needs to measure frame times on reference hardware. Discrete footprint samples and a regional phase grid cannot resolve structures narrower than their spacing.
