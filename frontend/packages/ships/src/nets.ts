import { clamp, TAU, type Vec2, type WaveSampler } from '@aos/contracts';

export type NetReading =
  | { kind: 'idle' | 'cooldown' }
  | { kind: 'out'; id: number; elapsedSec: number; readyInSec: number; fullInSec: number; bout: boolean }
  | {
      kind: 'haul' | 'fouled';
      id: number;
      elapsedSec: number;
      soakSec: number;
      units: number;
      bout: boolean;
      cooling: boolean;
    };

export type NetPhase = 'idle' | 'cast' | 'soak' | 'ready' | 'full' | 'haul' | 'fouled' | 'cooldown';
const smooth = (fraction: number) => {
  const x = clamp(fraction, 0, 1);
  return x * x * (3 - 2 * x);
};

export function netPose(reading: NetReading) {
  let phase: NetPhase,
    spread = 0,
    lift = 0,
    trail = 0,
    fullness = 0,
    catchUnits = 0,
    cleared = 0;
  if (reading.kind === 'out') {
    phase =
      reading.fullInSec <= 0 ? 'full' : reading.readyInSec <= 0 ? 'ready' : reading.elapsedSec < 4 ? 'cast' : 'soak';
    spread = smooth(reading.elapsedSec / 4);
    fullness = reading.elapsedSec / Math.max(1, reading.elapsedSec + reading.fullInSec);
  } else if (reading.kind === 'haul' || reading.kind === 'fouled') {
    const haul = reading.kind === 'haul';
    phase = reading.elapsedSec < (haul ? 8 : 5) ? reading.kind : reading.cooling ? 'cooldown' : 'idle';
    spread = (1 - smooth(reading.elapsedSec / (haul ? 4.8 : 1.8))) * smooth(reading.soakSec / 4);
    cleared = smooth((reading.elapsedSec - (haul ? 7 : 3.5)) / (haul ? 1 : 1.5));
    lift = haul ? smooth((reading.elapsedSec - 3) / 3.9) : 0;
    trail = haul ? 0 : smooth(reading.elapsedSec / 1.8);
    catchUnits = phase === 'haul' ? reading.units : 0;
  } else phase = reading.kind;
  return { phase, spread, lift, trail, fullness, catchUnits, cleared };
}
export type NetPose = ReturnType<typeof netPose>;

/** A representative shoal; the actual count in baskets stays in the receipt. */
export function catchFishCount(units: number): number {
  return Math.min(20, Math.ceil(2.4 * Math.sqrt(Math.max(0, units))));
}

export function netDepth(pose: NetPose) {
  return (1.05 + 0.11 * catchFishCount(pose.catchUnits)) * (1 - 0.65 * smooth((pose.cleared - 0.5) * 2));
}

/** The fish is already below the surface at the beginning and end of its arc. */
export function fishBreach(time: number, index: number) {
  const age = ((time * 0.285 + index * 0.618) % 1) * 3.5;
  const air = clamp(age / 0.84, 0, 1);
  return {
    along: (air - 0.5) * 1.65,
    rise: -0.51 + 4.9 * air * (1 - air),
    pitch: Math.atan2(4.9 * (2 * air - 1), 1.65),
    splash: clamp((age - 0.69) / 0.64, 0, 1),
  };
}

export interface NetPoint {
  x: number;
  y: number;
  z: number;
  waterY: number;
}

/** Shape of the cork rope in horizontal hull coordinates, then sample at its rendered world position. */
export function placeCork(
  out: NetPoint,
  u: number,
  pose: NetPose,
  beam: number,
  side: number,
  rail: { x: number; y: number; z: number },
  ship: Vec2,
  heading: number,
  waves: WaveSampler,
  time: number,
): void {
  const a = u * TAU + 0.125 * pose.spread * Math.sin(2 * TAU * u + 0.86) - 0.125 * pose.spread * Math.sin(0.86),
    loop = 1 - Math.cos(a),
    swing = Math.sin(a);
  const pocket = 0.72 + 0.049 * catchFishCount(pose.catchUnits) * pose.lift;
  const slack = 1 + pose.spread * (0.046 * Math.sin(4 * a) + 0.022 * Math.sin(7 * a));
  const x =
    rail.x +
    side *
      (0.55 + 0.52 * pose.lift + (pocket + 0.95 * beam * pose.spread) * loop * slack - 4.05 * pose.lift * pose.cleared);
  const z = rail.z - (1.3 + beam * pose.spread) * swing * slack - beam * 0.77 * pose.spread * loop;
  const localX = x + (rail.x + side * (0.55 + 0.42 * Math.sin(3 * a)) - x) * pose.trail;
  const localZ = z + (rail.z - beam * (0.8 + 2.3 * loop + 0.23 * swing) - z) * pose.trail;
  const s = Math.sin(heading),
    c = Math.cos(heading);
  out.x = ship.x + c * localX + s * localZ;
  out.z = ship.z - s * localX + c * localZ;
  out.waterY = waves.heightAt?.(out.x, out.z, time) ?? waves.sample(out.x, out.z, time).height;
  const overRail = netDepth(pose) * smooth((pose.lift - 0.76) / 0.24) - 0.7 * pose.cleared;
  out.y = out.waterY + 0.075 + (rail.y + overRail - out.waterY - 0.075) * pose.lift - 0.95 * pose.trail * pose.cleared;
}
