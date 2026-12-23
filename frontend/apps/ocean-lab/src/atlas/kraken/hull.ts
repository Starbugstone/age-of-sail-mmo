import { clamp, type ShipVisualSpec, type Vec2 } from '@aos/contracts';
import { fromRig } from './choreography';

export type Hull = Pick<ShipVisualSpec, 'beamM' | 'lengthM'>;
/** The shipped brig. Every combat hull shares her lines. */
export const BRIG: Hull = { beamM: 8, lengthM: 30 };
export type Ship = { pos: Vec2; headingRad: number };

// Half-breadth of the planking from transom to stem, measured on the brig.
// Fractions of the length from amidships and of half the beam.
const BREADTH = [
  [-0.5, 0.7],
  [-0.4, 0.93],
  [-0.27, 1.05],
  [0.13, 1.03],
  [0.27, 0.95],
  [0.33, 0.8],
  [0.4, 0.6],
  [0.467, 0.25],
  [0.5, 0.02],
] as const;

export function halfBreadth(z: number, hull: Hull) {
  const u = clamp(z / hull.lengthM, -0.5, 0.5);
  let i = 1;
  while (i < BREADTH.length - 1 && u > BREADTH[i]![0]) i++;
  const [a, from] = BREADTH[i - 1]!,
    [b, to] = BREADTH[i]!;
  return 0.5 * hull.beamM * (from + ((to - from) * (u - a)) / (b - a));
}

/** The bulwark is low in the waist and a deck higher at either end. */
export function railHeight(z: number, hull: Hull) {
  const u = Math.abs(z / hull.lengthM + 0.007);
  return hull.lengthM * (0.114 + 0.034 * clamp((u - 0.095) / 0.03, 0, 1));
}

export function toHull(ship: Ship, p: Vec2): Vec2 {
  const x = p.x - ship.pos.x,
    z = p.z - ship.pos.z;
  const c = Math.cos(ship.headingRad),
    s = Math.sin(ship.headingRad);
  return { x: x * c - z * s, z: x * s + z * c };
}
export const fromHull = (ship: Ship, p: Vec2): Vec2 => fromRig({ ...ship.pos, bearing: ship.headingRad }, p);

/** Outside the planking, metres to the nearest strake. Zero inside. */
export function hullGap(ship: Ship, p: Vec2, hull: Hull) {
  const at = toHull(ship, p);
  const half = hull.lengthM / 2;
  if (Math.abs(at.z) <= half && Math.abs(at.x) <= halfBreadth(at.z, hull)) return 0;
  let gap = Infinity;
  for (let i = 0; i <= 60; i++) {
    const z = half * (i / 30 - 1);
    gap = Math.min(gap, Math.hypot(at.z - z, Math.max(0, Math.abs(at.x) - halfBreadth(z, hull))));
  }
  return gap;
}

/** The rail between the ship's middle and the creature, away from the stem and
 * the transom. The hull frame is starboard +X, bow +Z. */
export function nearRail(ship: Ship, from: Vec2, hull: Hull): Vec2 {
  const at = toHull(ship, from);
  const side = at.x < 0 ? -1 : 1;
  const across = Math.max(0.001, Math.abs(at.x));
  let z = 0;
  for (let i = 0; i < 12; i++)
    z = clamp((halfBreadth(z, hull) * at.z) / across, -0.33 * hull.lengthM, 0.33 * hull.lengthM);
  return { x: side * halfBreadth(z, hull), z };
}

/** A missed blow belongs in open water. Nudge it out from under a hull that
 * has only just cleared the threatened circle. */
export function openWater(ship: Ship, p: Vec2, hull: Hull, room = 4): Vec2 {
  if (hullGap(ship, p, hull) >= room) return p;
  const dx = p.x - ship.pos.x,
    dz = p.z - ship.pos.z;
  const r = Math.hypot(dx, dz) || 1;
  for (let push = 0.5; push < hull.lengthM; push += 0.5) {
    const q = { x: p.x + (dx / r) * push, z: p.z + (dz / r) * push };
    if (hullGap(ship, q, hull) >= room) return q;
  }
  return p;
}
