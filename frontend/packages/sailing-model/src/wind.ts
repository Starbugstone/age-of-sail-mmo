import { angleDelta, clamp, vectorToHeading, type WindState } from '@aos/contracts';

export interface ApparentWind {
  /** Angle the apparent wind comes from, relative to the bow, radians; positive = from starboard. */
  readonly relRad: number;
  readonly speedMs: number;
}

/** Apparent wind felt aboard a ship moving at speedMs along headingRad. */
export function apparentWind(wind: WindState, headingRad: number, speedMs: number): ApparentWind {
  // True wind velocity points where it blows TO; ship motion adds a head wind.
  const toRad = wind.fromRad + Math.PI;
  const ax = Math.sin(toRad) * wind.speedMs - Math.sin(headingRad) * speedMs;
  const az = Math.cos(toRad) * wind.speedMs - Math.cos(headingRad) * speedMs;
  const speed = Math.hypot(ax, az);
  if (speed < 1e-6) return { relRad: 0, speedMs: 0 };
  return { relRad: angleDelta(headingRad, vectorToHeading(-ax, -az)), speedMs: speed };
}

/** Cosmetic heel from wind pressure on the sails, radians, starboard-down positive. */
export function windHeel(apparent: ApparentWind, sailFill: number, maxHeelRad = 0.14): number {
  const pressure = clamp((apparent.speedMs / 14) ** 2, 0, 1.4);
  // Wind from starboard pushes the ship over to port (port side down = negative roll).
  return clamp(-Math.sin(apparent.relRad) * pressure * sailFill * maxHeelRad, -maxHeelRad * 1.3, maxHeelRad * 1.3);
}
