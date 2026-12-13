import type { ChartPlace, Vec2, WorldQuery } from '@aos/contracts';
import { velastraPlan, torreGrigiaPlan } from './harbourPlans';
import catalogue from '@shared/data/economy/settlements.json';
import quays from '@shared/data/world/harbour-quays.json';

type Settlement = (typeof catalogue.settlements)[number];

export function portPlaces(layouts: readonly HarbourLayout[]): ChartPlace[] {
  return layouts.map(({ port, landing }) => ({
    id: port.id,
    name: port.name,
    kind: 'port',
    pos: port.harbour,
    settlement: port.pos,
    landing,
  }));
}

export interface HarbourPart {
  kind: string;
  x: number;
  z: number;
  y: number;
  angle: number;
  width: number;
  length: number;
  maxLod: number;
}

interface Obstacle {
  side: number;
  inland: number;
  width: number;
  length: number;
}

function layOut(port: Settlement, field: WorldQuery) {
  const facing = ((port.quay.seawardDeg + 180) * Math.PI) / 180;
  const dx = Math.sin(facing),
    dz = Math.cos(facing);
  const position = (side: number, inland: number): Vec2 => ({
    x: port.quay.x + dz * side + dx * inland,
    z: port.quay.z - dx * side + dz * inland,
  });
  const parts: HarbourPart[] = [],
    obstacles: Obstacle[] = [];
  function add(kind: string, side: number, inland: number, y: number, turn = 0, width = 1, length = 1, maxLod = 2) {
    parts.push({ kind, ...position(side, inland), y, angle: facing + (turn * Math.PI) / 180, width, length, maxLod });
  }
  function ground(side: number, inland: number) {
    const { x, z } = position(side, inland);
    return field.elevationAt(x, z);
  }
  function houses(rows: readonly (readonly [string, number, number, number])[]) {
    for (const [kind, side, inland, turn] of rows) {
      // Cut into the uphill bank; stone cellars take up the fall on the seaward side.
      const floor = ground(side, inland) + 0.22;
      add(kind, side, inland, floor, turn);
      // A paved landing and its parapet tie each door into the hillside.
      const w = kind === 'warehouse' ? 16 : kind === 'watchtower' ? 14 : 11;
      add('terrace', side, inland - 2.0, floor + 0.12, turn, w, 8.8);
      add('terrace', side + w * 0.31, inland - 6.1, floor + 0.83, turn, w * 0.29, 0.49, 1);
    }
  }
  const fishing = port.kind === 'fishing-village';
  const centreSide = (port.pos.x - port.quay.x) * dz - (port.pos.z - port.quay.z) * dx;
  const centreInland = (port.pos.x - port.quay.x) * dx + (port.pos.z - port.quay.z) * dz;
  const feature = fishing ? 'chapel' : 'watchtower';
  houses([[feature, centreSide, centreInland, fishing ? -9 : 12]]);
  const plan = fishing ? velastraPlan : torreGrigiaPlan;
  houses(plan.houses);
  if (fishing) {
    for (const [side, inland, turn] of [
      [-5, 24, -15],
      [-11, 35, -32],
      [20, 12, -82],
    ] as const)
      add('skiff', side, inland, Math.max(0.15, ground(side, inland)), turn, 1, 1, 1);
    for (const [side, inland] of [
      [2, 23],
      [16, 18],
      [-13, 50],
    ] as const)
      add('nets', side, inland, Math.max(0.5, ground(side, inland)), 12, 1, 1, 0);
  }
  // The moored centre is 5.3 m off the jetty face (2.7 m from its centreline).
  const head = -Math.hypot(port.berth.x - port.quay.x, port.berth.z - port.quay.z) + 8;
  const deck = 1.65;
  const quay = quays.find((q) => q.id === port.id);
  if (!quay) throw new Error('Missing stone quay plan for ' + port.id);
  const { seawardEnd: stoneEnd, inlandEnd: stoneStart, width: stoneWidth } = quay;
  add(port.id + '-quay', 0, 0, deck);
  obstacles.push({ side: 0, inland: (stoneEnd + stoneStart) / 2, width: stoneWidth, length: stoneStart - stoneEnd });
  const stemLength = stoneEnd - head - 2.7;
  const bents = Math.ceil(stemLength / 6);
  for (let i = 0; i < bents; i++)
    add('jetty', 0, stoneEnd - ((i + 0.5) * stemLength) / bents, deck, 0, 1, stemLength / bents / 6);
  obstacles.push({ side: 0, inland: (stoneEnd + head + 2.7) / 2, width: 5.4, length: stemLength });
  for (let i = -3; i < 3; i++) add('jetty', (i + 0.5) * 6, head, deck, 90);
  obstacles.push({ side: 0, inland: head, width: 36, length: 5.4 });
  add('lantern', -16, head, deck);
  const light = { ...position(-16, head), y: deck + 4.62 };
  add('goods', 0.88, -13, deck, 13, 1, 1, 1);
  add('goods', 11, head, deck, -93, 1, 1, 1);
  if (quay.yard) {
    add('crane', 0, -18, deck, 90, 1, 1, 1);
    // A flat walled salt yard at the foot of the climb to the watchtower.
    const { yard } = quay;
    const inland = (yard.seawardEnd + yard.inlandEnd) / 2;
    obstacles.push({ side: 0, inland, width: yard.width, length: yard.inlandEnd - yard.seawardEnd });
    for (const side of [-13, -7, 7, 13]) add('salt', side, inland, deck, side * 3, 0.8, 0.85, 1);
  }
  // Switchbacks link the waterside to the upper streets. Each tread follows the actual rock profile.
  const lane = plan.lane;
  for (let i = 1; i < lane.length; i++) {
    const [s0, d0] = lane[i - 1]!,
      [s1, d1] = lane[i]!;
    const span = Math.hypot(s1 - s0, d1 - d0);
    const count = Math.ceil(span / 1.35);
    const turn = (Math.atan2(s1 - s0, d1 - d0) * 180) / Math.PI;
    const width = 2.17;
    const length = span / count - 0.035; // Masonry joints keep adjacent cheek walls disjoint.
    const sideSlope = (s1 - s0) / span;
    const inlandSlope = (d1 - d0) / span;
    for (let j = 0; j < count; j++) {
      const t = (j + 0.5) / count;
      const side = s0 + (s1 - s0) * t,
        inland = d0 + (d1 - d0) * t;
      let top = -Infinity;
      for (let col = -2; col <= 2; col++) {
        const u = (col * width) / 4;
        for (let row = -2; row <= 2; row++) {
          const v = (row * length) / 4;
          top = Math.max(top, ground(side + inlandSlope * u + sideSlope * v, inland - sideSlope * u + inlandSlope * v));
        }
      }
      add('terrace', side, inland, top + 0.16, turn, width, length, 1);
    }
  }
  // Houses, trees and retaining walls follow the stepped lanes up from each landing.
  for (const [side, inland] of plan.trees) add('cypress', side, inland, ground(side, inland), 0, 1, 1, 1);
  for (const [side, inland] of plan.walls) add('terrace', side, inland, ground(side, inland) + 1.4, 8, 7.2, 0.86, 1);
  // Scheduled gulls use terrain-relative flight. These resting birds share the actual roof and pile height.
  const roofs = parts.filter((p) => p.kind === 'white-house').slice(0, 2);
  for (const roof of roofs) parts.push({ ...roof, kind: 'perched-gull', y: roof.y + 7.86, maxLod: 0 });
  for (const side of [-12.6, 11.4]) add('perched-gull', side, head + 2.42, deck + 0.73, 32, 1, 1, 0);
  // Survey the same rectangles checked by harbourObstruction, in the kit's local frame.
  const landing = obstacles.map(({ side, inland, width, length }) => [
    position(side - width / 2, inland - length / 2),
    position(side + width / 2, inland - length / 2),
    position(side + width / 2, inland + length / 2),
    position(side - width / 2, inland + length / 2),
  ]);
  return { port, parts, light, dx, dz, obstacles, landing };
}

export function harbourLayouts(regionId: string, field: WorldQuery) {
  return regionId === catalogue.regionId ? catalogue.settlements.map((p) => layOut(p, field)) : [];
}
export type HarbourLayout = ReturnType<typeof layOut>;

/** The finite landing surfaces feed the existing hull footprint probes, independently of visual LOD. */
export function harbourObstruction(layouts: readonly HarbourLayout[], x: number, z: number) {
  for (const { port, dx, dz, obstacles } of layouts) {
    const east = x - port.quay.x,
      north = z - port.quay.z;
    if (Math.abs(east) > 125 || Math.abs(north) > 125) continue;
    const side = east * dz - north * dx,
      inland = east * dx + north * dz;
    for (const o of obstacles)
      if (Math.abs(side - o.side) <= o.width / 2 && Math.abs(inland - o.inland) <= o.length / 2) return 1.65;
  }
  return -Infinity;
}

/** Exact horizontal distance to the nearest solid landing rectangle, zero inside it. */
export function distanceToLanding(layouts: readonly HarbourLayout[], x: number, z: number): number {
  let nearest = Infinity;
  for (const { port, dx, dz, obstacles } of layouts) {
    const east = x - port.quay.x,
      north = z - port.quay.z;
    const side = east * dz - north * dx,
      inland = east * dx + north * dz;
    for (const box of obstacles) {
      nearest = Math.min(
        nearest,
        Math.hypot(
          Math.max(0, Math.abs(side - box.side) - box.width / 2),
          Math.max(0, Math.abs(inland - box.inland) - box.length / 2),
        ),
      );
    }
  }
  return nearest;
}
