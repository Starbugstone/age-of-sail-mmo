import type { Vec2 } from '@aos/contracts';
import { districts } from '../port/district';
import { pigment, smooth } from './coastalCover';
import { distance, ports } from './geography';
import { monumentRoom, type Monument } from './monuments';
import { districtExtent } from './townStyles';

/**
 * The heights that carry a city's castle or temple. The measured land smooths a rock like the
 * Acropolis away, and the quay levels the rest, so a profile may ask for one: `crag` is the
 * height in metres of its level top. It is part of the drawn ground, so houses climb it and
 * trees grow on it. Its place depends on the coastline alone, never on which tile is loaded.
 */
export interface Hill extends Vec2 {
  /** Half the width of the level top, and the length of the slope round it. */
  top: number;
  run: number;
  high: number;
  port: Port;
  monument: Monument;
}

type Port = (typeof ports)[number];
type Shore = (x: number, z: number) => number;
const { abs, atan2, ceil, cos, floor, hypot, max, sin } = Math;

/** Metres outside the walkable quay district and its terraces. */
export function quayMargin(port: Port, x: number, z: number) {
  const { halfWidth, back } = districtExtent(port.town.rank);
  const c = cos(port.headingRad),
    s = sin(port.headingRad);
  const u = x - port.x,
    v = z - port.z;
  return max(abs(u * c - v * s) - halfWidth, u * s + v * c - back);
}

/** A place in a city profile as a point on the chart. */
export function placeIn(port: Port, [u, v]: readonly [number, number]): Vec2 {
  const c = cos(port.headingRad),
    s = sin(port.headingRad);
  return { x: port.x + u * c + v * s, z: port.z + v * c - u * s };
}

/** The spot nearest to `target` where a building with this much room stands dry. */
export function spotNear(target: Vec2, reach: number, fits: (p: Vec2) => boolean) {
  for (let k = 0, r = 0; r < reach; k++, r = 15 * Math.sqrt(k)) {
    const p = { x: target.x + r * sin(2.4 * k), z: target.z + r * cos(2.4 * k) };
    if (fits(p)) return p;
  }
  return undefined;
}

export function dryRound(shore: Shore, p: Vec2, room: number, margin = 9) {
  for (let k = 0; k < 8; k++) {
    const a = (k * Math.PI) / 4;
    if (shore(p.x + room * sin(a), p.z + room * cos(a)) < margin) return false;
  }
  return true;
}

function raise(port: Port, shore: Shore): Hill[] {
  const hills: Hill[] = [];
  const others = ports.filter((p) => p !== port && distance(p, port) < 3000);
  for (const monument of districts.ports[port.town.id]?.skyline ?? []) {
    if (!monument.crag) continue;
    const room = monumentRoom(monument);
    const at = spotNear(
      placeIn(port, monument.at),
      420,
      (p) =>
        quayMargin(port, p.x, p.z) > room * 0.8 &&
        others.every((o) => quayMargin(o, p.x, p.z) > room + 30) &&
        hills.every((o) => distance(o, p) > o.top + room) &&
        dryRound(shore, p, room * 0.95, 14),
    );
    if (at)
      hills.push({ ...at, top: room * 0.92, run: 26 + 1.75 * monument.crag, high: monument.crag, port, monument });
  }
  return hills;
}

const square = 700;
const cities = ports.filter((p) => districts.ports[p.town.id]?.skyline?.some((m) => m.crag));
/** Cities whose hills may reach into a square of the chart. */
const reach = new Map<string, Port[]>();
for (const p of cities)
  for (let i = -ceil(1100 / square); i <= ceil(1100 / square); i++)
    for (let j = -ceil(1100 / square); j <= ceil(1100 / square); j++) {
      const key = floor(p.x / square) + i + ',' + (floor(p.z / square) + j);
      reach.set(key, [...(reach.get(key) ?? []), p]);
    }

/** The hills of the home ports over one coastline. */
export function cityHills(shore: Shore) {
  const known = new Map<string, Hill[]>();
  function of(port: Port) {
    let hills = known.get(port.town.id);
    if (!hills) known.set(port.town.id, (hills = raise(port, shore)));
    return hills;
  }
  return {
    of,
    /** Ground height with the hills on it: `h` is the measured one, `d` metres from the water. */
    lift(x: number, z: number, h: number, d: number) {
      const near = reach.get(floor(x / square) + ',' + floor(z / square));
      if (!near) return h;
      for (const port of near)
        for (const hill of of(port)) {
          const dx = x - hill.x,
            dz = z - hill.z,
            range = hypot(dx, dz);
          if (range > hill.top + hill.run * 1.35) continue;
          // Spurs and gullies run down the slope; the top stays level for its walls.
          const a = atan2(dx, dz);
          const spur = 0.16 * sin(3 * a + hill.x) + 0.1 * sin(7 * a + hill.z) + 0.09 * pigment(0.03 * x, 0.03 * z);
          const t = (range - hill.top) / (hill.run * (1 + spur));
          if (t >= 1) continue;
          // A steep shoulder of rock under the top, then a long foot that carries houses.
          const slope = t <= 0 ? 1 : 0.62 * (1 - smooth(0, 0.55, t)) + 0.38 * (1 - smooth(0.2, 1, t));
          const clear = smooth(2, 46, quayMargin(port, x, z)) * smooth(9, 48, d);
          h = max(h, h + (hill.high - h) * slope * clear);
        }
      return h;
    },
  };
}
export type CityHills = ReturnType<typeof cityHills>;
