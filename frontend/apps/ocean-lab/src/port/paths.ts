import streets from '@shared/data/captain/streets.json';
import type { Vec2 } from '@aos/contracts';

export type PortService = 'market' | 'shipyard' | 'inventory' | 'tavern' | 'board';
export interface Stop extends Vec2 {
  readonly id: PortService | 'chapel';
  readonly label: string;
}

interface Obstacle extends Vec2 {
  r: number;
}

export interface StreetPlan {
  stops: readonly Stop[];
  merchants: readonly Obstacle[];
  walls: readonly { left: number; right: number; front: number; back: number }[];
  obstacles: readonly Obstacle[];
}

export const berth = { id: 'board', label: 'Board ship', ...streets.berth } as const;
export const stops: readonly Stop[] = [
  { id: 'market', label: 'Market', x: -11, z: 25.5 },
  { id: 'inventory', label: 'Entrepôt', x: -4, z: 5.5 },
  { id: 'chapel', label: 'Chapel', x: 0, z: 25.5 },
  { id: 'tavern', label: 'Tavern', x: 11, z: 25.5 },
  { id: 'shipyard', label: 'Shipyard', x: 26, z: 5.5 },
  berth,
];

export const merchants = streets.merchants;
export const olives = streets.trees;
const lanes = streets.lanes as [number, number][];
const [front, back] = streets.gates as [number, number];
const island: StreetPlan = {
  stops,
  merchants,
  walls: Array.from({ length: lanes.length + 1 }, (_, i) => ({
    left: lanes[i - 1]?.[1] ?? -32,
    right: lanes[i]?.[0] ?? 32,
    front,
    back,
  })),
  obstacles: [...merchants, ...olives.map((p) => ({ ...p, r: 1.45 })), streets.fountain],
};

export function nearbyStop(p: Vec2, plan = island) {
  return plan.stops.find((s) => Math.hypot(s.x - p.x, s.z - p.z) <= 1.65);
}

export function townSound(p: Vec2, hour: number, plan = island) {
  const close = (id: PortService, reach: number) => {
    const s = plan.stops.find((s) => s.id === id)!;
    return Math.max(0, 1 - Math.hypot(s.x - p.x, s.z - p.z) / reach);
  };
  const day = hour >= 6 && hour < 20;
  return {
    waterfront: Math.max(0, 1 - (p.z + 4) / 21),
    yard: close('shipyard', 12) * (day ? 1 : 0.2),
    voices: 0.07 + Math.max(close('market', 22) * (day ? 0.93 : 0.18), close('tavern', 17) * (day ? 0.55 : 0.87)),
  };
}

export function validPortPosition(value: unknown, plan = island): value is Vec2 {
  if (!value || typeof value !== 'object' || !('x' in value) || !('z' in value)) return false;
  const { x, z } = value;
  if (typeof x !== 'number' || typeof z !== 'number' || !Number.isFinite(x) || !Number.isFinite(z)) return false;
  if (z < -4 || z > 25.9 || Math.abs(x) > 31) return false;
  return (
    !plan.walls.some((w) => x > w.left && x < w.right && z > w.front && z < w.back) &&
    plan.obstacles.every((o) => Math.hypot(o.x - x, o.z - z) >= o.r)
  );
}

export function clearStreet(a: Vec2, b: Vec2, plan: StreetPlan): boolean {
  const dx = b.x - a.x,
    dz = b.z - a.z;
  for (const w of plan.walls) {
    if (Math.max(a.z, b.z) <= w.front || Math.min(a.z, b.z) >= w.back) continue;
    const at = (z: number) => a.x + dx * Math.max(0, Math.min(1, (z - a.z) / dz));
    const x0 = dz ? at(w.front) : a.x,
      x1 = dz ? at(w.back) : b.x;
    if (Math.max(x0, x1) > w.left + 1e-8 && Math.min(x0, x1) < w.right - 1e-8) return false;
  }
  const sq = dx * dx + dz * dz;
  if (!sq) return true;
  return plan.obstacles.every((o) => {
    const t = Math.max(0, Math.min(1, ((o.x - a.x) * dx + (o.z - a.z) * dz) / sq));
    return Math.hypot(a.x + t * dx - o.x, a.z + t * dz - o.z) >= o.r;
  });
}

// A circumscribed ring guarantees that adjacent nodes have a clear straight leg.
function graph(plan: StreetPlan) {
  const nodes: Vec2[] = [
    ...plan.walls.flatMap((w) => [w.front, w.back].flatMap((z) => [w.left, w.right].map((x) => ({ x, z })))),
    ...plan.obstacles.flatMap((o) =>
      Array.from({ length: 12 }, (_, i) => {
        const angle = (i * Math.PI) / 6,
          r = o.r / Math.cos(Math.PI / 12) + 0.05;
        return { x: o.x + Math.cos(angle) * r, z: o.z + Math.sin(angle) * r };
      }),
    ),
  ].filter((p) => validPortPosition(p, plan));
  const visibility = nodes.map(() => new Int8Array(nodes.length));
  return {
    nodes,
    visible(i: number, j: number) {
      const row = visibility[i]!;
      if (!row[j]) row[j] = visibility[j]![i] = clearStreet(nodes[i]!, nodes[j]!, plan) ? 1 : -1;
      return row[j] > 0;
    },
  };
}

const graphs = new WeakMap<StreetPlan, ReturnType<typeof graph>>();

/** Shortest visible path over a small, bounded graph. Only runs on a new click. */
export function walkRoute(start: Vec2, end: Vec2, plan = island): Vec2[] {
  if (!validPortPosition(start, plan) || !validPortPosition(end, plan)) return [];
  if (clearStreet(start, end, plan)) return [end];
  let route = graphs.get(plan);
  if (!route) {
    route = graph(plan);
    graphs.set(plan, route);
  }
  const points = [start, ...route.nodes, end];
  const cost = points.map(() => Infinity),
    previous = new Map<number, number>();
  const heuristic = points.map((a) => Math.hypot(a.x - end.x, a.z - end.z));
  const pending = new Set(points.keys());
  cost[0] = 0;
  while (pending.size) {
    let next = -1,
      best = Infinity;
    for (const i of pending)
      if (cost[i]! + heuristic[i]! < best) {
        next = i;
        best = cost[i]! + heuristic[i]!;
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
      const distance = cost[next]! + Math.hypot(a.x - b.x, a.z - b.z);
      if (distance >= cost[j]!) continue;
      if (next === 0 || j === points.length - 1 ? clearStreet(a, b, plan) : route.visible(next - 1, j - 1)) {
        cost[j] = distance;
        previous.set(j, next);
      }
    }
  }
  return [];
}

/** Slide along walls when a diagonal key press meets the edge of a path. */
export function manualStep(p: Vec2, dx: number, dz: number, plan = island): Vec2 {
  const x = p.x + dx,
    z = p.z + dz;
  for (const candidate of [
    { x, z },
    { x, z: p.z },
    { x: p.x, z },
  ]) {
    if (validPortPosition(candidate, plan) && clearStreet(p, candidate, plan))
      return candidate.x === p.x && candidate.z === p.z ? p : candidate;
  }
  return p;
}
