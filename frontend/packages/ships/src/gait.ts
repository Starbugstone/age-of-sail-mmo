import { clamp } from '@aos/contracts';
import type { DeckStation } from './crew';
import type { Sole, Stance } from './figure';

/** Share of a foot's double step that it spends on the planks. */
const SUPPORT = 0.62;
/** Resting ankles beside the root, metres to the right and ahead, and the turn-out. */
export const REST = { x: 0.105, z: 0.02, out: 0.14 };

export interface Tread {
  /** 0 standing, 1 in full stride. */
  walking: number;
  /** The share of the weight on the starboard foot. */
  load: number;
  /** How far each foot leads the hips, metres. */
  port: number;
  starboard: number;
}

export const createTread = (): Tread => ({ walking: 0, load: 0.5, port: 0, starboard: 0 });

const smooth = (x: number) => x * x * (3 - 2 * x);
export const ease = (from: number, to: number, x: number) => smooth(clamp((x - from) / (to - from), 0, 1));

/** Put one sole down beside a station, on that station's planks. */
export function plant(out: Sole, p: DeckStation, side: number, x = REST.x, z = side * REST.z, turn = REST.out) {
  const yaw = (p.yaw * Math.PI) / 180;
  const s = Math.sin(yaw),
    c = Math.cos(yaw);
  const dx = side * x * c + z * s,
    dz = -side * x * s + z * c;
  out.x = p.x + dx;
  out.z = p.z + dz;
  out.y = p.y + dx * p.slopeX + dz * p.slopeZ;
  out.yaw = yaw + side * turn;
  out.pitch = 0;
  out.slopeX = p.slopeX;
  out.slopeZ = p.slopeZ;
}

const from: Sole = { x: 0, y: 0, z: 0, yaw: 0, pitch: 0, slopeX: 0, slopeZ: 0 };
const to: Sole = { ...from };

const ROLL = 0.62,
  REACH = 0.24;

/**
 * Walk any route without a memory of the last frame. The route gives the body's place at a clock
 * reading. A foot stands where the body passes over it in the middle of its support, so a planted
 * sole cannot slide, and both feet finish side by side.
 */
export function tread(
  feet: Stance['feet'],
  route: (clock: number) => DeckStation,
  clock: number,
  start: number,
  end: number,
  steps: number,
): Tread {
  const step = (end - start) / steps;
  const place = (k: number) => route(start + step * clamp(k, 0, steps));
  const u = (clamp(clock, start, end) - start) / step;
  const { x, z, yaw: bearing } = place(u);
  const yaw = (bearing * Math.PI) / 180;
  /** How far the body travels between two plants, as a share of a full stride. */
  const stride = (k: number) => {
    const { x: ax, z: az } = place(k);
    const b = place(k + 2);
    return Math.min(1, Math.hypot(b.x - ax, b.z - az) / 1.1);
  };
  const lead = [0, 0];
  let load = 0.5;
  for (const i of [0, 1]) {
    const side = i ? 1 : -1;
    const foot = i ? feet.starboard : feet.port;
    // Plant k supports the body from SUPPORT steps before it passes until SUPPORT steps after.
    const k = i + 2 * Math.floor((u - i + SUPPORT) / 2);
    const off = Math.max(0, k + SUPPORT),
      land = Math.min(steps, k + 2 - SUPPORT);
    plant(from, place(k), side);
    if (u > off && land > off) {
      const t = clamp((u - off) / (land - off), 0, 1),
        s = smooth(t);
      plant(to, place(k + 2), side);
      const span = Math.hypot(to.x - from.x, to.z - from.z);
      const turn = Math.atan2(Math.sin(to.yaw - from.yaw), Math.cos(to.yaw - from.yaw));
      const high = Math.sin(Math.PI * t) * Math.min(0.1, 0.075 * span + 0.05 * Math.abs(turn));
      foot.x = from.x + (to.x - from.x) * s;
      foot.y = from.y + (to.y - from.y) * s + high;
      foot.z = from.z + (to.z - from.z) * s;
      foot.yaw = from.yaw + turn * s;
      foot.slopeX = from.slopeX + (to.slopeX - from.slopeX) * s;
      foot.slopeZ = from.slopeZ + (to.slopeZ - from.slopeZ) * s;
      // Peel off the toe, carry the foot level and reach with the heel.
      const reach = stride(k);
      foot.pitch =
        reach * ((off > 0 ? ROLL * (1 - ease(0, 0.6, t)) : 0) - (land < steps ? REACH * ease(0.5, 1, t) : 0));
      load += side * -0.5 * Math.sin(Math.PI * t);
    } else {
      Object.assign(foot, from);
      if (land > off && off > 0) foot.pitch = ROLL * stride(k) * ease(off - 0.45, off, u);
      const down = k - SUPPORT;
      if (down > 0) foot.pitch -= REACH * stride(k - 2) * (1 - ease(down, down + 0.25, u));
    }
    lead[i] = (foot.x - x) * Math.sin(yaw) + (foot.z - z) * Math.cos(yaw);
  }
  return { walking: ease(0, 0.8, u) * ease(0, 0.8, steps - u), load, port: lead[0]!, starboard: lead[1]! };
}
