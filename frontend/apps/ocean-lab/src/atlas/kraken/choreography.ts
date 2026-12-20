import type { Vec2 } from '@aos/contracts';
import tuning from '@shared/data/pve/kraken.json';

export const CYCLE_SEC = tuning.choreography.cycleMs / 1000;
export const IMPACT_SEC = tuning.choreography.impactMs / 1000;
export const PLUNGE_SEC = tuning.choreography.plungeMs / 1000;

export type Breach = Vec2 & { bearing: number };

/** Project a point from the Kraken's rig into the horizontal world plane. */
export function fromRig(at: Breach, local: Vec2) {
  const c = Math.cos(at.bearing),
    s = Math.sin(at.bearing);
  return { x: at.x + local.x * c + local.z * s, z: at.z + local.z * c - local.x * s };
}
const phases = [
  [0, 'emerge', 'Surfacing'],
  [5, 'idle', 'Watching'],
  [10, 'windup', 'Arms rising'],
  [16.5, 'strike', 'Striking'],
  [17.75, 'grab', 'Grasping'],
  [19.25, 'recoil', 'Recoiling'],
  [22.5, 'dive', 'Diving'],
] as const;
export type KrakenPhase = (typeof phases)[number][1];

export function cycleTime(timeSec: number, reducedMotion = false) {
  // Reduced motion holds on the breathing part of the take, with no sudden lunge.
  return reducedMotion
    ? 6.75 + 0.13 * Math.sin((timeSec * Math.PI) / 7)
    : ((timeSec % CYCLE_SEC) + CYCLE_SEC) % CYCLE_SEC;
}

export function choreography(second: number) {
  let i = phases.length - 1;
  while (i > 0 && second < phases[i]![0]) --i;
  const [start, phase, label] = phases[i]!;
  return {
    phase,
    label,
    second,
    phaseSec: second - start,
    durationSec: (phases[i + 1]?.[0] ?? CYCLE_SEC) - start,
    cycleSec: CYCLE_SEC,
  };
}

/** A fixed point in the world. The ship is free to orbit it or sail away from it. */
export function lair(start: { pos: Vec2; headingRad: number }) {
  const bearing = start.headingRad + Math.atan2(22, 36);
  return {
    x: start.pos.x + Math.sin(bearing) * Math.hypot(22, 36),
    z: start.pos.z + Math.cos(bearing) * Math.hypot(22, 36),
    bearing,
  };
}
