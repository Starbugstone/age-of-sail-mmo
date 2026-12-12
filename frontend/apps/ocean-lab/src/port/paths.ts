import type { Vec2 } from '@aos/contracts';

export type PortService = 'market' | 'shipyard' | 'inventory' | 'tavern' | 'board';
export interface Stop extends Vec2 {
  readonly id: PortService | 'chapel';
  readonly label: string;
}

export const berth = { id: 'board', label: 'Board ship', x: 0, z: -3.6 } as const;
export const stops: readonly Stop[] = [
  { id: 'market', label: 'Market', x: -11, z: 25.5 },
  { id: 'inventory', label: 'Entrepôt', x: -4, z: 5.5 },
  { id: 'chapel', label: 'Chapel', x: 0, z: 25.5 },
  { id: 'tavern', label: 'Tavern', x: 11, z: 25.5 },
  { id: 'shipyard', label: 'Shipyard', x: 26, z: 5.5 },
  berth,
];

export function nearbyStop(p: Vec2) {
  return stops.find((s) => Math.hypot(s.x - p.x, s.z - p.z) <= 1.65);
}

// Shared street plan. Coordinates already include the captain's clearance.
const lanes = [
  [-21, -16],
  [-1.25, 1.25],
  [16, 21],
] as const;
const gates = [6, 14.5];
export const merchants = stops
  .filter((stop) => stop.id !== 'board' && stop.id !== 'chapel')
  .map((stop) => ({ x: stop.x + 0.74, z: stop.z + 0.34, r: 0.54 }));
export const olives = [
  { x: -7.5, z: 0.5 },
  ...[-1, 1].flatMap((side) => [
    { x: 22 * side, z: -1.24 },
    { x: 7 * side, z: 19 },
    { x: 25 * side, z: 21 },
  ]),
];
const obstacles = [...merchants, ...olives.map((p) => ({ ...p, r: 1.45 })), { x: 4.5, z: 0.75, r: 1.65 }];

const market = stops.find((s) => s.id === 'market')!;
const tavern = stops.find((s) => s.id === 'tavern')!;
const yard = stops.find((s) => s.id === 'shipyard')!;
export function townSound(p: Vec2, hour: number) {
  const close = (s: Stop, reach: number) => Math.max(0, 1 - Math.hypot(s.x - p.x, s.z - p.z) / reach);
  const day = hour >= 6 && hour < 20;
  return {
    waterfront: Math.max(0, 1 - (p.z + 4) / 21),
    yard: close(yard, 12) * (day ? 1 : 0.2),
    voices: 0.07 + Math.max(close(market, 22) * (day ? 0.93 : 0.18), close(tavern, 17) * (day ? 0.55 : 0.87)),
  };
}

export function validPortPosition(value: unknown): value is Vec2 {
  if (!value || typeof value !== 'object' || !('x' in value) || !('z' in value)) return false;
  const { x, z } = value;
  if (typeof x !== 'number' || typeof z !== 'number' || !Number.isFinite(x) || !Number.isFinite(z)) return false;
  if (z < -4 || z > 25.9 || Math.abs(x) > 31 || (z > 6 && z < 14.5 && !lanes.some(([lo, hi]) => x >= lo && x <= hi)))
    return false;
  return obstacles.every((o) => Math.hypot(o.x - x, o.z - z) >= o.r);
}

/** Endpoints are walkable. Check both lane entrances and the closest point on the leg to each obstruction. */
function clear(a: Vec2, b: Vec2): boolean {
  const dx = b.x - a.x,
    dz = b.z - a.z;
  if (Math.max(a.z, b.z) > 6 && Math.min(a.z, b.z) < 14.5) {
    // Clip to the building row. Both intersections must lie in the same lane.
    const at = (z: number) => a.x + dx * Math.max(0, Math.min(1, (z - a.z) / dz));
    const x0 = dz ? at(6) : a.x,
      x1 = dz ? at(14.5) : b.x;
    if (!lanes.some(([lo, hi]) => Math.min(x0, x1) >= lo - 1e-8 && Math.max(x0, x1) <= hi + 1e-8)) return false;
  }
  const sq = dx * dx + dz * dz;
  if (!sq) return true;
  return obstacles.every((o) => {
    const t = Math.max(0, Math.min(1, ((o.x - a.x) * dx + (o.z - a.z) * dz) / sq));
    return Math.hypot(a.x + t * dx - o.x, a.z + t * dz - o.z) >= o.r;
  });
}

// A circumscribed ring guarantees that adjacent nodes have a clear straight leg.
const nodes: Vec2[] = [
  ...gates.flatMap((z) => lanes.flat().map((x) => ({ x, z }))),
  ...obstacles.flatMap((o) =>
    Array.from({ length: 12 }, (_, i) => {
      const angle = (i * Math.PI) / 6,
        r = o.r / Math.cos(Math.PI / 12) + 0.05;
      return { x: o.x + Math.cos(angle) * r, z: o.z + Math.sin(angle) * r };
    }),
  ),
].filter(validPortPosition);

// Static visibility costs are shared by all clicks in both ports.
let visibility: boolean[][] | undefined;

/** Shortest visible path over a small, bounded graph. Only runs on a new click. */
export function walkRoute(start: Vec2, end: Vec2): Vec2[] {
  if (!validPortPosition(start) || !validPortPosition(end)) return [];
  if (clear(start, end)) return [end];
  visibility ??= nodes.map((a) => nodes.map((b) => clear(a, b)));
  const points = [start, ...nodes, end];
  const cost = points.map(() => Infinity),
    previous = new Map<number, number>();
  const pending = new Set(points.keys());
  cost[0] = 0;
  while (pending.size) {
    let next = -1,
      best = Infinity;
    for (const i of pending)
      if (cost[i]! < best) {
        next = i;
        best = cost[i]!;
      }
    if (next < 0) return [];
    if (next === points.length - 1) {
      const path: Vec2[] = [];
      for (let i = next; i !== 0; i = previous.get(i)!) path.unshift(points[i]!);
      return path;
    }
    pending.delete(next);
    const a = points[next]!;
    for (const j of pending) {
      const b = points[j]!;
      const distance = best + Math.hypot(a.x - b.x, a.z - b.z);
      if (distance < cost[j]! && (visibility[next - 1]?.[j - 1] ?? clear(a, b))) {
        cost[j] = distance;
        previous.set(j, next);
      }
    }
  }
  return [];
}

/** Slide along walls when a diagonal key press meets the edge of a path. */
export function manualStep(p: Vec2, dx: number, dz: number): Vec2 {
  const x = p.x + dx,
    z = p.z + dz;
  for (const candidate of [
    { x, z },
    { x, z: p.z },
    { x: p.x, z },
  ]) {
    if (validPortPosition(candidate) && clear(p, candidate))
      return candidate.x === p.x && candidate.z === p.z ? p : candidate;
  }
  return p;
}
