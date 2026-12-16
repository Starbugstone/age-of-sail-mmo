import { clamp, TAU, type Vec2, type WaveSampler } from '@aos/contracts';

export const NET_FLOATS = 41;

export type NetReading =
  | { kind: 'idle' | 'cooldown' }
  | {
      kind: 'out';
      towed?: boolean;
      id: number;
      elapsedSec: number;
      readyInSec: number;
      fullInSec: number;
      bout: boolean;
    }
  | {
      kind: 'haul' | 'fouled';
      towed?: boolean;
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
  return { phase, towed: 'towed' in reading && !!reading.towed, spread, lift, trail, fullness, catchUnits, cleared };
}
export type NetPose = ReturnType<typeof netPose>;

/** A representative shoal; the actual count in crates stays in the receipt. */
export function catchFishCount(units: number): number {
  return Math.min(20, Math.ceil(2.4 * Math.sqrt(Math.max(0, units))));
}

export function netDepth(pose: NetPose) {
  const gathered = 2.45 + 0.094 * catchFishCount(pose.catchUnits);
  return (gathered + (4.6 - gathered) * pose.spread) * (1 - 0.68 * smooth((pose.cleared - 0.5) * 2));
}

/** The mouth draws shut above the catch. The bulge is widest low down and rounds under at the foot. */
export function bagRadius(pose: NetPose, v: number) {
  const count = catchFishCount(pose.catchUnits);
  const neck = 0.53 + 0.012 * count;
  const belly = 0.84 + 0.054 * count;
  const rise = smooth(v / 0.71);
  return (neck + (belly - neck) * rise) * Math.sqrt(Math.max(0, 1 - Math.max(0, (v - 0.71) / 0.29) ** 2));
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
  const { spread, lift, cleared, trail } = pose;
  // A seine paid out from two ends. Keep the wings separate against the ship,
  // letting the lee bight belly aft. Both ends come together under the bridle.
  const a = u * TAU;
  const sweep = a - 0.048 * Math.sin(2 * a) + 0.083 * (1 - Math.cos(2 * a));
  const bight = 1 - Math.cos(sweep);
  const slack = 1 + 0.052 * Math.sin(5 * sweep) + 0.021 * Math.sin(9 * sweep + 0.4);
  const openX = 0.82 + beam * (1.12 * bight * slack + 0.087 * Math.sin(2 * sweep));
  const openZ = beam * ((u - 0.5) * 0.94 - 1.47 * Math.sin(sweep) * slack - 0.51 * bight);
  const radius = bagRadius(pose, 0) * (1 + 0.086 * Math.cos(5 * a));
  const neckX = 1.32 + 0.96 * lift - radius * Math.cos(a) - (2.28 + 0.19 * beam) * cleared;
  const neckZ = -radius * Math.sin(a);
  const x = neckX + (openX - neckX) * spread;
  const z = neckZ + (openZ - neckZ) * spread;
  const localX = rail.x + side * (x + (0.67 + 0.4 * Math.sin(3 * a) - x) * trail);
  const localZ = rail.z + z + (beam * (-0.8 - 2.3 * bight - 0.23 * Math.sin(sweep)) - z) * trail;
  const s = Math.sin(heading),
    c = Math.cos(heading);
  out.x = ship.x + c * localX + s * localZ;
  out.z = ship.z - s * localX + c * localZ;
  out.waterY = waves.heightAt?.(out.x, out.z, time) ?? waves.sample(out.x, out.z, time).height;
  const overRail = netDepth(pose) * smooth((lift - 0.61) / 0.39) - 0.7 * cleared;
  out.y = out.waterY + 0.075 + (rail.y + overRail - out.waterY - 0.075) * lift - 0.95 * trail * cleared;
}

/** Along the port wing to the codend and back up the starboard wing.
 * Bend progressively astern so the pocket follows a turn after the mouth. */
export function placeTowCork(
  out: NetPoint,
  u: number,
  pose: NetPose,
  beam: number,
  stern: { y: number; z: number },
  ship: Vec2,
  heading: number,
  lag: number,
  waves: WaveSampler,
  time: number,
) {
  const { spread, lift, cleared } = pose;
  const across = 2 * u - 1;
  const aft = 1 - Math.abs(across);
  const a = u * TAU;
  const radius = bagRadius(pose, 0) * (1 + 0.086 * Math.cos(5 * a));
  // Round the last few spans around the catch instead of meeting at a sharp point.
  const reach = beam * (1.15 + (1.94 * (9 * aft - aft ** 9)) / 8);
  const pocket = smooth((aft - 0.58) / 0.28) * Math.sin(Math.PI * across * 3);
  const wing = beam * (across * (1.03 + 0.34 * Math.sin(Math.PI * aft)) + 0.145 * pocket);
  const bend = lag * (0.35 + 0.65 * aft);
  const width = wing * Math.cos(bend) - reach * Math.sin(bend);
  const length = reach * Math.cos(bend) + wing * Math.sin(bend);
  const x = width * spread - radius * Math.sin(a) * (1 - spread);
  const z =
    stern.z -
    (1.5 + 0.8 * lift) * (1 - spread) -
    length * spread +
    radius * Math.cos(a) * (1 - spread) +
    (2.3 + 0.22 * beam) * cleared;
  const c = Math.cos(heading),
    s = Math.sin(heading);
  out.x = ship.x + c * x + s * z;
  out.z = ship.z - s * x + c * z;
  out.waterY = waves.heightAt?.(out.x, out.z, time) ?? waves.sample(out.x, out.z, time).height;
  const overRail = netDepth(pose) * smooth((lift - 0.61) / 0.39) - 0.7 * cleared;
  out.y = out.waterY + 0.09 + (stern.y + overRail - out.waterY - 0.09) * lift;
}
