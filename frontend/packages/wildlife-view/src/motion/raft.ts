/**
 * Gulls resting on the water in a loose raft, and how they leave it when a ship comes near
 * (docs/wildlife.md §9.11). A pure function of the raft's seed, the bird and the time since it was
 * put up, so a stepped view replays the same flight. Allocation-free.
 */
import { boilHash } from '../boil';

/** A ship this close to the edge of the raft puts it up, and only if she makes this way. */
export const FLUSH_RANGE_M = 75;
export const FLUSH_SPEED_MS = 0.6;
/** Every bird is out of sight by now. */
export const RAFT_GONE_SEC = 80;
/** Close enough to be read as one flock from the deck. Single birds a boat's length apart pass for foam. */
const SPACING_M = 1.2;
const RUN_MS = 3,
  CRUISE_MS = 10.5,
  GATHER_SEC = 1.7;

export interface RaftBird {
  flying: boolean;
  /** Beating its wings, or gliding once it has its height. */
  beating: boolean;
  dx: number;
  dz: number;
  heightM: number;
  headingRad: number;
  pitch: number;
  roll: number;
}
export const createRaftBird = (): RaftBird => ({
  flying: false,
  beating: false,
  dx: 0,
  dz: 0,
  heightM: 0,
  headingRad: 0,
  pitch: 0,
  roll: 0,
});

export const raftRadiusM = (count: number) => SPACING_M * Math.sqrt(count);

/** `sinceSec` is the time since the raft was put up, negative while it rests; `awayRad` points from the ship to it. */
export function raftBird(seed: number, i: number, sinceSec: number, awayRad: number, out: RaftBird): RaftBird {
  const place = 2.39996 * i + 6.28318 * boilHash(seed, i, 1);
  const reach = SPACING_M * Math.sqrt(i + 0.6 * boilHash(seed, i, 2));
  out.dx = reach * Math.sin(place);
  out.dz = reach * Math.cos(place);
  const facing = 6.28318 * boilHash(seed, 0, 3) + 1.1 * (boilHash(seed, i, 4) - 0.5);
  // The near birds go first and the rest follow them up.
  const near = -(out.dx * Math.sin(awayRad) + out.dz * Math.cos(awayRad));
  const t = sinceSec - Math.max(0, 0.9 - 0.13 * near + 0.7 * boilHash(seed, i, 5));
  out.flying = t > 0;
  out.beating = false;
  out.headingRad = facing;
  out.heightM = out.pitch = out.roll = 0;
  if (!out.flying) return out;
  const side = boilHash(seed, 0, 6) < 0.5 ? -1 : 1;
  const course = awayRad + side * 0.35 + 0.9 * (boilHash(seed, i, 7) - 0.5);
  const turn = side * (0.005 + 0.006 * boilHash(seed, i, 8));
  // Once round onto its course it holds one wide, easy curve: the chord of that arc is exact.
  const eased = 1 - Math.exp(-t / GATHER_SEC);
  const run = CRUISE_MS * t - (CRUISE_MS - RUN_MS) * GATHER_SEC * eased;
  const half = (turn * t) / 2;
  const chord = run * (Math.abs(half) > 1e-4 ? Math.sin(half) / half : 1);
  out.dx += chord * Math.sin(course + half);
  out.dz += chord * Math.cos(course + half);
  const swing = Math.atan2(Math.sin(course - facing), Math.cos(course - facing));
  const wheel = Math.min(1, t / 1.2);
  out.headingRad = facing + swing * wheel + turn * t;
  const top = 12 + 14 * boilHash(seed, i, 9);
  const climb = 1 - Math.exp(-t / 4.8);
  out.heightM = 0.15 * wheel + top * climb * climb;
  const rise = (2 * top * climb * (1 - climb)) / 4.8;
  out.pitch = Math.atan2(rise, CRUISE_MS);
  out.roll = swing * 0.25 * (1 - wheel) + side * 0.12 * eased;
  out.beating = t < 9 || (t / 2.7 + boilHash(seed, i, 10)) % 1 < 0.45;
  return out;
}
