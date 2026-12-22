import { existsSync, readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import type { Vec2 } from '@aos/contracts';
import { decodeTile, sampler, type ElevationAt } from './coastalDem';
import { coastalMesh } from './coastalMesh';
import { farTown } from './farTown';
import { Coast, distance, ports } from './geography';
import { pointsOfInterest } from './pointsOfInterest';
import { relief, surveyLand } from './relief';
import { quayMargin } from './cityHills';
import { createSettlements, growth, walled } from './settlement';
import { drawSettlement, footing, placeRadius, sight } from './settlementArt';

const read = (file: string) => gunzipSync(readFileSync(new URL(file, import.meta.url)));
const bytes = read('../../../../../shared/data/world/mediterranean/shore.bin');
const coast = new Coast(new Int32Array(bytes.buffer, bytes.byteOffset, bytes.byteLength / 4));
const grid = read('./elevation.bin');
const degrees = new Map<number, Uint8Array>();
/** The one-degree survey tiles around a point, as the worker would fetch them. */
function survey({ x, z }: Vec2): ElevationAt {
  const lat = 38 + z / 111320,
    lon = 15 + x / (111320 * Math.cos((38 * Math.PI) / 180));
  for (const a of [-0.2, 0.2])
    for (const b of [-0.2, 0.2]) {
      const n = Math.floor(lat + a),
        e = Math.floor(lon + b);
      const id = (89 - n) * 1000 + e;
      const name = `N${n}${e < 0 ? 'W' : 'E'}${String(Math.abs(e)).padStart(3, '0')}`;
      const file = `../../public/assets/world/relief/${name}.bin`;
      if (!degrees.has(id) && existsSync(new URL(file, import.meta.url))) degrees.set(id, decodeTile(read(file)));
    }
  return sampler(degrees);
}
let dem: ElevationAt;
const land = surveyLand(coast, grid, () => dem);
const lights = pointsOfInterest.filter((p) => p.kind === 'lighthouse').map((p) => p.pos);
const portNamed = (name: string) => ports.find((p) => p.town.name === name)!;
const snap = (n: number) => Math.round(n / 512) * 512;
const middle = (p: Vec2) => ({ x: snap(p.x), z: snap(p.z) });

function visit(name: string) {
  const port = portNamed(name),
    center = middle(port.town.approach);
  dem = survey(center);
  const settlements = createSettlements(land, lights);
  const places = pointsOfInterest
    .filter((p) => distance(p.pos, center) < 21000)
    .map((place) => ({ place, at: footing(land, place) }));
  const clock = [performance.now()];
  const plan = settlements.around(
    center,
    sight.far,
    places.map(({ place, at }) => ({ ...at, r: placeRadius({ ...place, size: at.size }) })),
  );
  clock.push(performance.now());
  const tile = relief(center, coast, grid, dem, plan);
  clock.push(performance.now());
  const surface = (x: number, z: number) => coastalMesh().surface(tile.positions, x, z);
  const town = drawSettlement(plan, places, tile, surface);
  clock.push(performance.now());
  if (process.env.TOWN_REPORT) {
    const kinds: Record<string, number> = {};
    for (const b of plan.buildings) kinds[b.kind] = (kinds[b.kind] ?? 0) + 1;
    const total = (i: number) => town.blocks.reduce((sum, b) => sum + 4 * b.data.quads[i]!, 0);
    console.log(
      name,
      'plan/relief/draw ms',
      clock.slice(1).map((t, i) => Math.round(t - clock[i]!)),
      'verts low/medium/high',
      [0, 1, 2].map(total),
      'near',
      town.blocks.filter((b) => b.near).reduce((sum, b) => sum + b.data.positions.length / 3, 0),
      'windows',
      town.windows.positions.length / 3,
      'trees',
      plan.trees.length,
      tile.trees.counts,
      tile.plants.counts,
      JSON.stringify(kinds),
    );
  }
  return { port, center, settlements, plan, tile, town, surface };
}

describe('settlements', () => {
  it.each(['Venice', 'Genoa', 'Valletta', 'Vernazza', 'Istanbul'])(
    '%s stands on dry land inside its budget',
    (name) => {
      const { port, plan, tile, town, surface, center } = visit(name);
      const houses = plan.buildings.filter((b) => b.kind === 'house');
      expect(houses.length).toBeGreaterThan(port.town.rank === 1 ? 500 : 60);
      let wet = 0,
        sunk = 0,
        inside = 0;
      for (const b of plan.buildings) {
        if (land.shore(b.x, b.z) < 12) wet++;
        if (distance(b, center) < 1000 && surface(b.x - center.x, b.z - center.z) < 0.3) sunk++;
        if (distance(b, port) < 400 && quayMargin(port, b.x, b.z) < 12) inside++;
      }
      expect({ wet, sunk, inside }).toEqual({ wet: 0, sunk: 0, inside: 0 });
      // Neighbours may share a wall line but never a floor.
      let closest = Infinity;
      for (const [i, a] of houses.entries())
        if (distance(a, port) < 260)
          for (let j = i + 1; j < houses.length; j++) closest = Math.min(closest, distance(a, houses[j]!));
      expect(closest).toBeGreaterThan(8.5);
      // Tuning budgets: what one tile may cost in vertices on each preset.
      const total = (part: number) => town.blocks.reduce((sum, b) => sum + 4 * b.data.quads[part]!, 0);
      expect(total(2)).toBeLessThan(460000);
      expect(total(0)).toBeLessThan(0.86 * total(2));
      expect(town.blocks.length).toBeLessThanOrEqual(8);
      for (const { data } of town.blocks) {
        expect(data.positions.every(Number.isFinite)).toBe(true);
        expect(data.indices.length).toBe(data.quads.at(-1)! * 6);
      }
      expect(tile.trees.counts[2]! + tile.plants.counts[2]!).toBeGreaterThan(0);
    },
    30000,
  );

  it('keeps every building in its place when the terrain tile moves', () => {
    const { settlements, center } = visit('Valletta');
    const inner = (at: Vec2) =>
      settlements
        .around(at, 5600)
        .buildings.filter((b) => Math.max(Math.abs(b.x - center.x), Math.abs(b.z - center.z)) < 2400)
        .map((b) => [b.kind, b.x.toFixed(3), b.z.toFixed(3), b.yaw.toFixed(4), b.floors, b.style].join())
        .sort();
    const here = inner(center);
    expect(here.length).toBeGreaterThan(500);
    // A fresh plan, asked in another order, must agree with the cached one.
    const again = createSettlements(land, lights);
    again.around({ x: center.x + 4096, z: center.z - 1536 }, 5600);
    const moved = again
      .around({ x: center.x + 512, z: center.z - 512 }, 5600)
      .buildings.map((b) => [b.kind, b.x.toFixed(3), b.z.toFixed(3), b.yaw.toFixed(4), b.floors, b.style].join());
    const known = new Set(moved);
    expect(here.filter((b) => !known.has(b))).toEqual([]);
  }, 30000);

  it('grows with the rank of a port and stays inside its reach', () => {
    const counts = ['Genoa', 'Vernazza'].map((name) => {
      const port = portNamed(name);
      dem = survey(port);
      const { buildings } = createSettlements(land, lights).town(port);
      expect(buildings.length).toBeLessThanOrEqual(growth.houses[port.town.rank as 1] + 60);
      for (const b of buildings) expect(distance(b, port)).toBeLessThan(growth.reach[port.town.rank as 1] + 20);
      return buildings.length;
    });
    expect(counts[0]).toBeGreaterThan(8 * counts[1]!);
    expect(walled(portNamed('Venice').town)).toBe(false);
    expect(walled(portNamed('Dubrovnik').town)).toBe(true);
  }, 30000);

  it('stands in for every distant waterfront at a small fixed cost', () => {
    for (const { town } of ports.filter((_, i) => i % 9 === 0 || ports[i]!.town.rank === 1)) {
      const { walls, windows } = farTown(town);
      expect(walls.positions.length / 12, town.name).toBeLessThan(1400);
      expect(walls.positions.length / 12, town.name).toBeGreaterThan(60);
      expect(walls.positions.every(Number.isFinite), town.name).toBe(true);
      expect(windows.positions.length, town.name).toBeGreaterThan(0);
    }
  });
});
