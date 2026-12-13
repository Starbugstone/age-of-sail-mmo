// Fractions of the shipyard loft at the design waterline. The power-series
// half-breadths fit the two inset buoyancy stations on each side of midships.
export const waterline = {
  bow: 0.439225,
  stern: -0.433526,
  halfBeam: 0.47,
  foreTaper: [0.2405, 0.191],
  aftTaper: [0.0993, 0.1092],
  trailStation: -0.48,
  bowOffsetBeam: 0.05,
} as const;

// Fit of skin() in assets/blender/ships/hull.py. Heights refer to the unscaled
// 30 m loft, positive toward the deck. Both ends rake out above the waterline.
// The rounded counter has a much steeper final taper than the entry.
export const loft = {
  stemRake: 0.01493,
  sternRake: 0.01293,
  counterRun: 1.17,
  // Height of the design waterline above the wave, in the unscaled loft.
  liftStart: 0.51,
  liftClear: 2.78,
  fore: [0.46, 0.17, 0.34],
  aft: [0.169, 0.2, 0.125],
  flare: [0.109, -0.029, 0.021],
  // Half-breadth at the centre, with three successive tangents down to the keel.
  sections: [
    [0.47, 0.048],
    [0.502, 0.123],
    [0.635, 0.218],
  ],
} as const;

/** Half-breadth in the hull's local frame, for the live spray and surface shader. */
export function immersedWidth(lengthM: number, beamM: number, alongM: number, heightM: number) {
  const y = Math.max(-2.85, Math.min(2.5, heightM / Math.max(0.6, lengthM / 30)));
  const fore = alongM > 0;
  const end = fore ? waterline.bow + loft.stemRake * y : -waterline.stern + loft.sternRake * y;
  const station = Math.abs(alongM) / (lengthM * end);
  if (station > 1) return 0;
  let mid = 0.495;
  for (const [intercept, slope] of loft.sections) mid = Math.min(mid, intercept + slope * y);
  const q = station * station;
  const q4 = q * q;
  const q8 = q4 * q4;
  const [a, b, c] = fore ? loft.fore : loft.aft;
  const [da, db, dc] = loft.flare;
  const flare = fore ? 0 : Math.max(-2, Math.min(2, y));
  const taper = q * (a - da * flare) + q4 * (b - db * flare) + (fore ? q8 : q8 * q8) * (c - dc * flare);
  return beamM * mid * (1 - taper);
}

// tan(asin(1/3)) for the steady deep-water envelope.
export const kelvinSpread = 1 / Math.sqrt(8);
export const bowToTrail = waterline.bow - waterline.trailStation;
// The squared outer radius of the lantern reflection on the water, in square metres.
export const lanternRangeSquared = 1000;
export const wakeTexelM = 1440 / 384;

export function wakeStrength(speedMs: number) {
  const u = Math.min(1, Math.max(0, (speedMs - 0.12) / 5));
  return u * u * (3 - 2 * u);
}

// A steep rising front can slap the stem even while the ship has no way on.
function waveSlap(breaking: number, riseMs: number) {
  return Math.min(1, Math.max(0, (riseMs - 0.62) / 1.65)) * breaking;
}

/** Extra wash on meeting a face. Clearance is in the common 30 m loft. */
export function bowImpact(breaking: number, upSlope: number, riseMs: number, clearance: number) {
  const entry = Math.min(1, Math.max(0, 3.4 * upSlope, waveSlap(breaking, riseMs)));
  const wet = Math.min(1, Math.max(0, (loft.liftClear - clearance) / (loft.liftClear - loft.liftStart)));
  return entry * wet * wet * (3 - 2 * wet);
}

/** Positive when the bow drives up a wave face. Keep some wash on the back of a swell. */
export function sprayStrength(speedMs: number, breaking: number, upSlope: number, riseMs = 0) {
  const impact = Math.min(1, Math.max(0, 0.27 + 3.4 * upSlope));
  const underway = wakeStrength(speedMs) * (0.41 + 0.31 * breaking + 0.65 * impact);
  const slap = waveSlap(breaking, riseMs);
  return Math.min(1, underway + (1 - 0.78 * underway) * slap);
}

// At a fixed phase, increasing time moves the crest towards decreasing depth.
export const surfRadiansPerMetre = 3.2;
export const surfRadiansPerSecond = 1.45;

/** A fraction of the available velocity head. Limit the visible rise to the
 * smaller of 6% of beam or 48 cm on the largest vessel. */
export function bowRise(speedMs: number, beamM: number) {
  return Math.min(0.48, 0.06 * beamM, (Math.max(0, speedMs) ** 2 * 0.32) / (2 * 9.81));
}
