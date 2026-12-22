import gear from '@shared/data/sailing/anchor.json';
import { clamp, type BoardingParty } from '@aos/contracts';
import type { CrewActivity, CrewLod, QualityPreset, SailPlan, Vec3 } from '@aos/contracts';
import { ease } from './gait';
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

/** Belaying points on the bulwark abreast of each rail station: metres outboard and above the
 * hand's planks, measured from the exported hulls. */
const PINS: Record<string, Record<string, readonly [number, number]>> = {
  'hero-merchant': { '-7.25': [1.28, 0.43], '4.18': [1.17, 0.44], '2.95': [1.18, 0.44] },
  'three-mast-trader': {
    '-6.525': [1.15, 0.39],
    '3.762': [1.05, 0.4],
    '2.655': [1.05, 0.4],
    '-7.74': [1.04, 0.42],
  },
  'lateen-coaster': { '-3.8667': [0.76, 0.27] },
};
export function railPin(hull: string, p: DeckStation): Vec3 {
  const pin = PINS[hull]?.[String(p.z)];
  if (!pin) throw new Error(`No belaying point beside the rail hand at ${p.z} on ${hull}`);
  return { x: p.x + Math.sign(p.x) * pin[0], y: p.y + pin[1], z: p.z };
}

/** The parked sweeps lie along both sides. Stand inboard of them, with this much room for feet and knees. */
export function clearOfSweeps(p: DeckStation, beam: number, room: number): DeckStation {
  const x = Math.sign(p.x) * Math.min(Math.abs(p.x), sweepRack(beam, p.z) - 0.1 - room);
  return { ...p, x, y: p.y + (x - p.x) * p.slopeX };
}
/** Room a rail hand gives up while boarders muster at the bulwark beside him, metres. */
export const GIVE_WAY = 0.95;
/** Whether a party on this side musters across a rail hand's own spot. */
export const crowded = (p: DeckStation, party: BoardingParty) =>
  Math.sign(p.x) === party.side && Math.abs(Math.abs(p.z) - MUSTER_LANE - MUSTER_PAIR) < 1;

/** How far from the keel a parked sweep lies abreast of a rail station. */
export const sweepRack = (beam: number, z: number) => beam * (z < 0 ? 0.39 : 0.32);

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

const MUSTER_SEC = 2.15,
  CROSS_SEC = 1.45;
/** Boarders gather in two lanes, the second pair this much further out along the rail. */
const MUSTER_LANE = 1.8,
  MUSTER_PAIR = 1.85;

/** Each lane leads to a landing in this ship's local space, including the other hull's roll. */
export function boardingStation(p: DeckStation, party: BoardingParty, i: number, still: boolean): DeckStation {
  const { age, beam, side, defenders } = party;
  const muster = still ? 1 : clamp((age - i * 0.12) / MUSTER_SEC, 0, 1);
  const target = party.landing?.[i];
  const crossing = target ? (still ? Number(age >= 3) : clamp((age - 3 - i * 0.55) / CROSS_SEC, 0, 1)) : 0;
  const lane = (i % 2 === 0 ? -1 : 1) * MUSTER_LANE;
  const x = side * (beam / 2 - (defenders ? 1.65 : i < 2 ? 0.62 : 1.55));
  const z = lane + (i >= 2 ? Math.sign(lane) * MUSTER_PAIR : 0);
  const y = beam * 0.36;
  const move = (from: number, rail: number, end = rail) => from + (rail - from) * muster + (end - rail) * crossing;
  // Run the way he is going, then face the other hull.
  const bearing = (Math.atan2(x - p.x, z - p.z) * 180) / Math.PI;
  const turn = (from: number, to: number) => ((to - from + 540) % 360) - 180;
  const yaw =
    muster < 1
      ? p.yaw + turn(p.yaw, bearing) * ease(0, 0.22, muster) + turn(bearing, side * 90) * ease(0.76, 1, muster)
      : side * 90;
  return {
    ...p,
    x: move(p.x, x, target?.x),
    y: move(p.y, y, target?.y) + 0.57 * Math.sin(Math.PI * crossing),
    z: move(p.z, z, target?.z),
    slopeX: p.slopeX * (1 - muster),
    slopeZ: p.slopeZ * (1 - muster),
    yaw,
  };
}

/** When the run to the rail starts, how long it takes in how many steps, and how far through the leap he is. */
export function boardingWalk(p: DeckStation, party: BoardingParty, i: number, still: boolean) {
  const from = boardingStation(p, { ...party, age: 0 }, i, false),
    { landing: _, ...muster } = party,
    to = boardingStation(p, { ...muster, age: 3 }, i, false);
  const steps = Math.max(3, Math.round(Math.hypot(to.x - from.x, to.z - from.z) / 0.95));
  const crossing = party.landing?.[i] && !still ? clamp((party.age - 3 - i * 0.55) / CROSS_SEC, 0, 1) : 0;
  return { start: i * 0.12, sec: MUSTER_SEC, steps, leap: crossing };
}
