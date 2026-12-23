/** Small pure helpers for the shared angle and unit conventions. */

export const TAU = Math.PI * 2;
export const MS_PER_KNOT = 1852 / 3600;
export const METRES_PER_NM = 1852;

export const knotsToMs = (kn: number): number => kn * MS_PER_KNOT;
export const msToKnots = (ms: number): number => ms / MS_PER_KNOT;

/** Normalise an angle to [0, 2π). */
export function wrapAngle(rad: number): number {
  const r = rad % TAU;
  return r < 0 ? r + TAU : r;
}

/** Signed smallest difference a → b, in (-π, π]. */
export function angleDelta(a: number, b: number): number {
  let d = wrapAngle(b - a);
  if (d > Math.PI) d -= TAU;
  return d;
}

/** A heading on the edge of a nonempty no-go sector is still inside it. */
export function isInNoGoSector(headingRad: number, windFromRad: number, halfAngleRad: number): boolean {
  return halfAngleRad > 0 && Math.abs(angleDelta(windFromRad, headingRad)) <= halfAngleRad + 1e-12;
}

/** Unit vector (x = east, z = north) for a heading measured clockwise from north. */
export function headingToVector(headingRad: number): { x: number; z: number } {
  return { x: Math.sin(headingRad), z: Math.cos(headingRad) };
}

/** Heading clockwise from north for a (dx east, dz north) vector. */
export function vectorToHeading(dx: number, dz: number): number {
  return wrapAngle(Math.atan2(dx, dz));
}

export const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));

/** Eases 0 to 1 with no jerk at either end. Held at 0 and 1 outside. */
export function smooth(t: number): number {
  const u = clamp(t, 0, 1);
  return u * u * (3 - 2 * u);
}

/** `smooth` over a range: 0 at `from`, 1 at `to`. The range may run downwards. */
export const ramp = (from: number, to: number, x: number): number => smooth((x - from) / (to - from));

/** 16-point compass label for a heading, e.g. "NW". */
export function compassPoint(headingRad: number): string {
  const points = ['N', 'NNE', 'NE', 'ENE', 'E', 'ESE', 'SE', 'SSE', 'S', 'SSW', 'SW', 'WSW', 'W', 'WNW', 'NW', 'NNW'];
  return points[Math.round(wrapAngle(headingRad) / (TAU / 16)) % 16] ?? 'N';
}

/** Lower bound of each Beaufort force in metres per second. */
export const BEAUFORT_MIN_MS = [0, 0.5, 1.6, 3.4, 5.5, 8, 10.8, 13.9, 17.2, 20.8, 24.5, 28.5, 32.7] as const;

export function beaufort(speedMs: number): number {
  const i = BEAUFORT_MIN_MS.findIndex((limit) => speedMs < limit);
  return i === -1 ? BEAUFORT_MIN_MS.length - 1 : Math.max(0, i - 1);
}
