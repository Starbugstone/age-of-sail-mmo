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

// At a fixed phase, increasing time moves the crest towards decreasing depth.
export const surfRadiansPerMetre = 3.2;
export const surfRadiansPerSecond = 1.45;
