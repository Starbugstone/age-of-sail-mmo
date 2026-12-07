import {
  angleDelta,
  clamp,
  isInNoGoSector,
  vectorToHeading,
  wrapAngle,
  type HullDefinition,
  type Vec2,
  type WindState,
} from '@aos/contracts';

const DEFAULT_NO_GO_RAD = (42 * Math.PI) / 180;
export const ARRIVAL_RADIUS_M = 60;

/** The polar is interpolated, so the sector ends at the last zero before the first positive speed. */
export function polarNoGoHalfAngle(polar: HullDefinition['polar']): number {
  const firstSailable = polar.speedFactor.findIndex((factor) => factor > 0);
  if (firstSailable === -1) return Math.PI;
  return ((polar.twaDeg[firstSailable - 1] ?? 0) * Math.PI) / 180;
}

/** A heading clear of the sector. A positive offset puts the wind on the port side. */
export function closeHauledCourse(windFromRad: number, noGoHalfAngleRad: number, side: -1 | 1): number {
  const clearance = Math.min(Math.PI, Math.max(DEFAULT_NO_GO_RAD, noGoHalfAngleRad) * 1.05);
  return wrapAngle(windFromRad + side * clearance);
}

export interface AutopilotCommand {
  readonly rudder: number;
  /** Heading the autopilot is holding (may differ from the bearing when the bearing is in the no-go zone). */
  readonly courseRad: number;
  readonly bearingRad: number;
  readonly distanceM: number;
  readonly arrived: boolean;
  /** True when the direct bearing lies in the no-go zone and the ship must tack. */
  readonly mustTack: boolean;
}

/**
 * Heading-hold assist towards a waypoint. Steering assistance only; it never changes speed rules.
 * Holds a course clear of the no-go sector on the current tack when the waypoint is upwind.
 */
export function steerToWaypoint(
  pos: Vec2,
  headingRad: number,
  yawRateRadS: number,
  waypoint: Vec2,
  wind: WindState,
  noGoHalfAngleRad = DEFAULT_NO_GO_RAD,
): AutopilotCommand {
  const dx = waypoint.x - pos.x;
  const dz = waypoint.z - pos.z;
  const distanceM = Math.hypot(dx, dz);
  const bearingRad = vectorToHeading(dx, dz);
  const mustTack = isInNoGoSector(bearingRad, wind.fromRad, noGoHalfAngleRad);
  let courseRad = bearingRad;
  if (mustTack) {
    // Stay on the tack we are on: the side of the wind the bow currently points to.
    const side = angleDelta(wind.fromRad, headingRad) < 0 ? -1 : 1;
    courseRad = closeHauledCourse(wind.fromRad, noGoHalfAngleRad, side);
  }
  const error = angleDelta(headingRad, courseRad);
  const rudder = clamp(error * 2.2 - yawRateRadS * 9, -1, 1);
  return { rudder, courseRad, bearingRad, distanceM, arrived: distanceM < ARRIVAL_RADIUS_M, mustTack };
}
