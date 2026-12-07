import {
  angleDelta,
  clamp,
  vectorToHeading,
  wrapAngle,
  type HullDefinition,
  type Vec2,
  type WindState,
} from '@aos/contracts';
import { polarFactor } from '@aos/sailing-model';

export const ARRIVAL_RADIUS_M = 60;

/** The polar is interpolated, so the sector ends at the last zero before the first positive speed. */
export function polarNoGoHalfAngle(polar: HullDefinition['polar']): number {
  const firstSailable = polar.speedFactor.findIndex((factor) => factor > 0);
  if (firstSailable === -1) return Math.PI;
  return ((polar.twaDeg[firstSailable - 1] ?? 0) * Math.PI) / 180;
}

/** Best upwind velocity made good, sampled every tenth of a degree once per hull. */
export function bestUpwindAngle(hull: HullDefinition): number {
  let bestAngle = 0;
  let bestVmg = 0;
  for (let tenth = 0; tenth < 900; tenth++) {
    const angle = (tenth * Math.PI) / 1800;
    const vmg = polarFactor(hull, angle) * Math.cos(angle);
    if (vmg > bestVmg) {
      bestAngle = angle;
      bestVmg = vmg;
    }
  }
  return bestAngle;
}

/** A positive offset puts the wind on the port side. */
export function closeHauledCourse(windFromRad: number, closeHauledAngleRad: number, side: -1 | 1): number {
  return wrapAngle(windFromRad + side * closeHauledAngleRad);
}

export function shouldTack(bearingRad: number, windFromRad: number, closeHauledAngleRad: number): boolean {
  return Math.abs(angleDelta(windFromRad, bearingRad)) < closeHauledAngleRad;
}

export interface AutopilotCommand {
  readonly rudder: number;
  /** Heading the autopilot is holding, including on an upwind leg. */
  readonly courseRad: number;
  readonly bearingRad: number;
  readonly distanceM: number;
  readonly arrived: boolean;
  /** True when the direct bearing lies inside the best upwind course. */
  readonly mustTack: boolean;
}

/**
 * Heading-hold assist towards a waypoint. Steering assistance only; it never changes speed rules.
 * Holds the best upwind course on the current tack when the waypoint is closer to the wind.
 */
export function steerToWaypoint(
  pos: Vec2,
  headingRad: number,
  yawRateRadS: number,
  waypoint: Vec2,
  wind: WindState,
  closeHauledAngleRad: number,
): AutopilotCommand {
  const dx = waypoint.x - pos.x;
  const dz = waypoint.z - pos.z;
  const distanceM = Math.hypot(dx, dz);
  const bearingRad = vectorToHeading(dx, dz);
  const mustTack = shouldTack(bearingRad, wind.fromRad, closeHauledAngleRad);
  let courseRad = bearingRad;
  if (mustTack) {
    // Stay on the tack we are on: the side of the wind the bow currently points to.
    const side = angleDelta(wind.fromRad, headingRad) < 0 ? -1 : 1;
    courseRad = closeHauledCourse(wind.fromRad, closeHauledAngleRad, side);
  }
  const error = angleDelta(headingRad, courseRad);
  const rudder = clamp(error * 2.2 - yawRateRadS * 9, -1, 1);
  return { rudder, courseRad, bearingRad, distanceM, arrived: distanceM < ARRIVAL_RADIUS_M, mustTack };
}
