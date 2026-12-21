import gear from '@shared/data/sailing/anchor.json';
import { clamp, type BoardingParty } from '@aos/contracts';
import type { CrewActivity, CrewLod, QualityPreset, SailPlan, Vec3 } from '@aos/contracts';
import { badlyDamaged, scarred } from './hullDamage';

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
  damage = 0,
  aft = false,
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
      if (hauling) return 'hauling';
      return damage >= (aft ? scarred : badlyDamaged) ? 'securing' : 'coiling';
    default:
      return 'idle';
  }
}

/** Upper body correction in ship axes. The hands stay on the controls and the feet stay planted. */
export function deckBalance(roll: number, pitch: number, still: boolean) {
  const x = -roll,
    z = pitch;
  const gain = still ? 0 : Math.min(0.6, 0.17 / Math.max(0.001, Math.hypot(x, z)));
  return { x: x * gain, z: z * gain };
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
  walking = 0,
): void {
  const rhythm = time * (activity === 'hauling' ? 3.4 : activity === 'capstan' ? 2.8 : 1.15) + phase;
  const stroke = calm ? 0 : Math.sin(rhythm);
  const lift = calm ? 0 : Math.cos(rhythm);
  let reach = 0,
    height = 0,
    lean = 0.019 * stroke,
    turn = calm ? 0 : 0.29 * Math.tanh(1.9 * Math.sin(time * 0.58 + phase)) + 0.06 * Math.sin(time * 1.56 - phase);
  switch (activity) {
    case 'boarding': {
      const lunge = calm ? 0 : Math.sin(time * 5.2 + phase);
      reach = 0.16 + 0.18 * lunge;
      height = 0.22 - 0.19 * lunge;
      lean = 0.09 + 0.11 * lunge;
      turn = 0.16 * stroke;
      break;
    }
    case 'rowing':
      reach = grip?.reach ?? 0;
      height = grip?.lift ?? 0;
      lean = reach * (calm ? 0.12 : 0.52);
      // The sailor's hands already move forward as the shoulders pivot at the waist.
      reach -= 0.23 * Math.sin(lean) + 0.3 * (Math.cos(lean) - 1);
      height += 0.3 * Math.sin(lean) + 0.23 * (1 - Math.cos(lean));
      turn = -0.28 * lean;
      break;
    case 'helm':
      // Joint 2 reads the otherwise unused reach channel as a glance.
      // Keep wheel and tiller travel tied solely to the rudder.
      reach = 1.6 * turn;
      turn = -0.74 * rudder;
      lean = 0.049 * stroke + 0.027 * lift;
      break;
    case 'patrol':
    case 'lookout': {
      // Raise one hand to shade the eyes, then lower it between scans.
      const shade = calm ? 0 : 0.5 + 0.5 * Math.tanh(3.1 * Math.sin(time * 0.86 + phase));
      const scan = shade * (1 - walking);
      turn *= 1.82 - 1.35 * walking;
      height = -0.15 + 0.68 * scan - 0.065 * walking;
      reach = -0.08 - 0.13 * walking;
      lean += 0.075 * scan + 0.09 * walking;
      break;
    }
    case 'securing': {
      // Bend over the rail, heave the lashing tight twice, then inspect the work.
      // Keep each hand's rope pinned to the same deck fitting throughout.
      const cycle = time * (0.98 + 0.11 * Math.sin(phase)) + phase;
      const brace = calm ? 0 : 0.5 + 0.5 * Math.tanh(3.2 * (Math.cos(cycle) + 0.16));
      const heave = brace * (0.5 - 0.5 * Math.cos(3 * cycle + 0.45 * Math.sin(cycle)));
      reach = 0.01 + 0.13 * brace - 0.26 * heave;
      height = -0.07 - 0.14 * brace + 0.31 * heave;
      lean = 0.08 + 0.38 * brace - 0.45 * heave;
      turn *= 1.32 - 1.2 * brace;
      break;
    }
    case 'coiling': {
      // Gather a few loops, settle the line, then reach for the next length.
      const work = calm ? 0 : 0.58 + 0.42 * Math.tanh(2.6 * Math.sin(time * 0.73 + phase));
      const pull = time * (2.65 + 0.23 * Math.cos(phase)) + phase + 0.44 * stroke;
      height = work * (0.075 + 0.16 * Math.cos(pull));
      reach = work * (0.035 + 0.145 * Math.sin(pull));
      lean += work * (0.066 + 0.115 * Math.sin(pull - 0.35));
      turn *= 1 - 0.65 * work;
      break;
    }
    case 'haul net':
      reach = 0.13 + 0.17 * stroke;
      height = -0.07 + 0.15 * lift;
      lean = 0.075 + 0.08 * stroke;
      break;
    case 'hauling':
      reach = 0.08 + 0.19 * stroke;
      height = 0.105 + 0.084 * lift;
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

/** Each lane leads to a landing in this ship's local space, including the other hull's roll. */
export function boardingStation(p: DeckStation, party: BoardingParty, i: number, still: boolean): DeckStation {
  const { age, beam, side, defenders } = party;
  const muster = still ? 1 : clamp((age - i * 0.12) / 2.15, 0, 1);
  const target = party.landing?.[i];
  const crossing = target ? (still ? Number(age >= 3) : clamp((age - 3 - i * 0.55) / 1.45, 0, 1)) : 0;
  const lane = (i % 2 === 0 ? -1 : 1) * 1.8;
  const x = side * (beam / 2 - (defenders ? 1.65 : i < 2 ? 0.62 : 1.55));
  const z = lane + (i >= 2 ? Math.sign(lane) * 1.85 : 0);
  const y = beam * 0.36;
  const move = (from: number, rail: number, end = rail) => from + (rail - from) * muster + (end - rail) * crossing;
  return {
    ...p,
    x: move(p.x, x, target?.x),
    y: move(p.y, y, target?.y) + 0.57 * Math.sin(Math.PI * crossing),
    z: move(p.z, z, target?.z),
    slopeX: p.slopeX * (1 - muster),
    slopeZ: p.slopeZ * (1 - muster),
    yaw: side * 90,
  };
}
