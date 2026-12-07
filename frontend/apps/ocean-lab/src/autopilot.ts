import { angleDelta, clamp, vectorToHeading, wrapAngle, type Vec2, type WindState } from '@aos/contracts';

/** Closest a course may point into the wind before the autopilot holds the edge of the no-go zone. */
export const NO_GO_HALF_ANGLE_RAD = (42 * Math.PI) / 180;
export const ARRIVAL_RADIUS_M = 60;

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
 * Holds the edge of the no-go zone on the current tack when the waypoint is upwind.
 */
export function steerToWaypoint(
  pos: Vec2,
  headingRad: number,
  yawRateRadS: number,
  waypoint: Vec2,
  wind: WindState,
): AutopilotCommand {
  const dx = waypoint.x - pos.x;
  const dz = waypoint.z - pos.z;
  const distanceM = Math.hypot(dx, dz);
  const bearingRad = vectorToHeading(dx, dz);
  const offWind = angleDelta(wind.fromRad, bearingRad);
  const mustTack = Math.abs(offWind) < NO_GO_HALF_ANGLE_RAD;
  let courseRad = bearingRad;
  if (mustTack) {
    // Stay on the tack we are on: the side of the wind the bow currently points to.
    const side = Math.sign(angleDelta(wind.fromRad, headingRad)) || 1;
    courseRad = wrapAngle(wind.fromRad + side * NO_GO_HALF_ANGLE_RAD * 1.05);
  }
  const error = angleDelta(headingRad, courseRad);
  const rudder = clamp(error * 2.2 - yawRateRadS * 9, -1, 1);
  return { rudder, courseRad, bearingRad, distanceM, arrived: distanceM < ARRIVAL_RADIUS_M, mustTack };
}
