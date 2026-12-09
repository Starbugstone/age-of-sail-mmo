import gear from '@shared/data/sailing/anchor.json';
import type { CrewActivity, CrewLod, QualityPreset, SailPlan, Vec3 } from '@aos/contracts';

export interface DeckStation extends Vec3 {
  readonly job: string;
  readonly yaw: number;
  readonly slopeX: number;
  readonly slopeZ: number;
}

export function crewLod(quality: QualityPreset, distance: number, traffic: boolean): CrewLod {
  if (quality === 'low') return 'hidden';
  if (distance < (traffic ? 60 : 76)) return 'full';
  return !traffic && distance < 135 ? 'simple' : 'hidden';
}

/** The watch turns a step of helm over a few fixed ticks. A keyboard order can jump from lock to lock. */
export function turnHelm(current: number, order: number, dtSec: number): number {
  return current + (order - current) * -Math.expm1(-dtSec / 0.22);
}

/** Date the order on the fixed simulation tick, including ticks advanced without rendering. */
export function haulingOrder(before: SailPlan, after: SailPlan, oldTack: number, newTack: number): boolean {
  return before !== after || (newTack !== 0 && newTack !== oldTack);
}

export function crewActivity(
  job: string,
  hauling: boolean,
  weighing: boolean,
  calm: boolean,
  workingNet = false,
): CrewActivity {
  if (job === 'rail' && workingNet) return 'haul net';
  if (calm) return 'idle';
  switch (job) {
    case 'captain':
      return 'helm';
    case 'lookout':
      return 'lookout';
    case 'capstan':
      return weighing ? 'capstan' : 'idle';
    case 'rail':
      return hauling ? 'hauling' : 'coiling';
    default:
      return 'idle';
  }
}

/** Reach, lift, body lean and head/helm turn for the artist's weighted vertex groups. */
export function writeCrewPose(
  out: Float32Array,
  offset: number,
  activity: CrewActivity,
  time: number,
  phase: number,
  rudder: number,
  calm: boolean,
  grip?: { reach: number; lift: number },
): void {
  const rhythm = time * (activity === 'hauling' ? 3.4 : activity === 'capstan' ? 2.8 : 1.15) + phase;
  const stroke = calm ? 0 : Math.sin(rhythm);
  const lift = calm ? 0 : Math.cos(rhythm);
  let reach = 0,
    height = 0,
    lean = 0.019 * stroke,
    turn = 0.24 * stroke;
  switch (activity) {
    case 'rowing':
      reach = grip?.reach ?? 0;
      height = grip?.lift ?? 0;
      lean = reach * 0.12;
      turn = 0;
      break;
    case 'helm':
      turn = -0.74 * rudder;
      lean *= 0.3;
      break;
    case 'lookout':
      height = 0.45 + 0.028 * lift;
      reach = -0.07;
      break;
    case 'coiling':
      height = 0.048 * lift;
      reach = 0.063 * stroke;
      break;
    case 'haul net':
      reach = 0.13 + 0.17 * stroke;
      height = -0.07 + 0.15 * lift;
      lean = 0.075 + 0.08 * stroke;
      break;
    case 'hauling':
      reach = 0.08 + 0.19 * stroke;
      height = 0.105 + 0.084 * stroke;
      lean = 0.092 * stroke;
      break;
    case 'capstan':
      reach = 0.105 + 0.037 * stroke;
      height = -0.14;
      lean = 0.058 + 0.046 * stroke;
      break;
  }
  out[offset] = reach;
  out[offset + 1] = height;
  out[offset + 2] = lean;
  out[offset + 3] = turn;
}

export interface CapstanDeck {
  readonly y: number;
  readonly slope: number;
  readonly crown: number;
  readonly sheer: number;
}

export function capstanAngle(remaining: number | undefined, calm: boolean): number {
  return calm || remaining === undefined ? 0 : -2 * Math.PI * Math.max(0, Math.min(1, 1 - remaining / gear.weighSec));
}

export function atHandspike(station: DeckStation, spindleZ: number, deck: CapstanDeck, angle: number): DeckStation {
  const x = station.x * Math.cos(angle) + (station.z - spindleZ) * Math.sin(angle);
  const dz = -station.x * Math.sin(angle) + (station.z - spindleZ) * Math.cos(angle);
  return {
    ...station,
    x,
    z: spindleZ + dz,
    yaw: station.yaw + (angle * 180) / Math.PI,
    y: deck.y + deck.slope * dz + deck.crown * x * x + deck.sheer * dz * dz,
    slopeX: 2 * deck.crown * x,
    slopeZ: deck.slope + 2 * deck.sheer * dz,
  };
}
