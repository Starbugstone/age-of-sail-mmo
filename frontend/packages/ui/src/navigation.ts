import { angleDelta, compassPoint, headingToVector, isInNoGoSector, wrapAngle } from '@aos/contracts';

const DEGREES_PER_RADIAN = 180 / Math.PI;

/** Clockwise bearing relative to the top of a dial, in (-π, π]. Positive is starboard. */
export function relativeBearing(referenceRad: number, bearingRad: number): number {
  return angleDelta(referenceRad, bearingRad);
}

/** Canvas rotations are clockwise because y increases downwards. North-up uses a reference of zero. */
export function canvasBearingRotation(bearingRad: number, referenceRad = 0): number {
  return relativeBearing(referenceRad, bearingRad);
}

/** SVG rotate() is clockwise too, but takes degrees. The artwork starts by pointing up. */
export function svgBearingRotation(bearingRad: number, referenceRad = 0): number {
  return canvasBearingRotation(bearingRad, referenceRad) * DEGREES_PER_RADIAN;
}

/** Canvas/SVG point at a clockwise bearing with north towards negative y. */
export function dialPoint(bearingRad: number, radius: number): { x: number; y: number } {
  const { x, z } = headingToVector(bearingRad);
  return { x: x * radius, y: -z * radius };
}

/** A flow arrow points downwind. Its tail is on the FROM side of the rose. */
export function windToBearing(windFromRad: number): number {
  return wrapAngle(windFromRad + Math.PI);
}

export function bearingLabel(bearingRad: number): string {
  const degrees = Math.round(wrapAngle(bearingRad) * DEGREES_PER_RADIAN) % 360;
  return `${String(degrees).padStart(3, '0')}° ${compassPoint(bearingRad)}`;
}

export function pointOfSail(headingRad: number, windFromRad: number, noGoHalfAngleRad: number): string {
  if (isInNoGoSector(headingRad, windFromRad, noGoHalfAngleRad)) return 'In irons';
  const degrees = Math.abs(relativeBearing(windFromRad, headingRad)) * DEGREES_PER_RADIAN;
  // Keep exact band boundaries stable when subtracting bearings introduces rounding noise.
  if (degrees < 75 - 1e-9) return 'Close-hauled';
  if (degrees < 105 - 1e-9) return 'Beam reach';
  if (degrees < 150 - 1e-9) return 'Broad reach';
  return 'Running';
}

export function noGoSectorPath(windFromRad: number, halfAngleRad: number, radius: number): string {
  if (halfAngleRad <= 0) return '';
  // Two arcs also handle a full circle, which SVG cannot draw as a single start/end pair.
  const start = dialPoint(windFromRad - halfAngleRad, radius);
  const mid = dialPoint(windFromRad, radius);
  const end = dialPoint(windFromRad + halfAngleRad, radius);
  return `M 0 0 L ${start.x} ${start.y} A ${radius} ${radius} 0 0 1 ${mid.x} ${mid.y} A ${radius} ${radius} 0 0 1 ${end.x} ${end.y} Z`;
}
