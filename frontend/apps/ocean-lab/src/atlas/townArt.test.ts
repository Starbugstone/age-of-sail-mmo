import { expect, it } from 'vitest';
import atlas from '@shared/data/world/mediterranean/atlas.json';
import type { MarketGood } from '../port/district';
import { waterfront } from '../port/waterfront';
import { townPlan } from './town';
import { townArt } from './townArt';

const planFor = (id: string) => townPlan(atlas.towns.find((t) => t.id === id)!);

it('keeps every home port within the sailing mesh budget', { timeout: 30000, tags: 'slow' }, () => {
  const over = [];
  for (const town of atlas.towns.filter((t) => t.rank === 1)) {
    const plan = townPlan(town);
    const art = townArt(plan, 'sea');
    const quads = art.buildings.indices!.length / 6;
    if (quads >= 25000) over.push([town.name, quads]);
    expect(art.buildings.positions!.every(Number.isFinite), town.name).toBe(true);
    expect(art.sites, town.name).toHaveLength(2 * plan.houses.length);
  }
  expect(over).toEqual([]);
});

it('keeps the same lamps and streets as detail increases, and only caches the last town', { timeout: 30000 }, () => {
  const venice = planFor('gn-3164603');
  const sailing = townArt(venice, 'sea');
  const shore = waterfront(false, 'low', venice);
  expect(sailing.sites).toEqual(shore.sites);
  expect(shore.sites).toHaveLength(2 * venice.houses.length);
  expect(shore.buildings.indices!.length).toBeGreaterThan(sailing.buildings.indices!.length);
  expect(waterfront(false, 'low', planFor(venice.streets.id))).toBe(shore);
  const next = waterfront(false, 'low', planFor('gn-2974733'));
  expect(next.sites).not.toEqual(shore.sites);
  const high = waterfront(false, 'high', planFor('gn-2974733'));
  expect(high.buildings.indices!.length).toBeGreaterThan(next.buildings.indices!.length);
  expect(high.sites).toEqual(next.sites);
  for (const art of [sailing, shore, next, high]) {
    for (const data of [art.buildings, art.lamps]) {
      expect(data.positions!.every(Number.isFinite)).toBe(true);
      expect(data.indices!.at(-1)).toBe(data.positions!.length / 3 - 1);
    }
  }
});

it('brings a town to life for a captain on foot, and builds none of it into the sea view', { timeout: 30000 }, () => {
  for (const id of ['gn-3164603', 'gn-3176219']) {
    const plan = planFor(id);
    const shore = townArt(plan, 'low');
    const p = shore.life!.positions;
    expect(p.length).toBeGreaterThan(3000);
    expect(p.every(Number.isFinite)).toBe(true);
    expect(shore.glows!.corners.length).toBeGreaterThan(0);
    expect(townArt(plan, 'sea').life).toBeUndefined();
  }
});

it('lays out what the port sells', { timeout: 30000 }, () => {
  const plan = planFor('gn-3164603');
  const stall = (wares: MarketGood[]) => Array.from(townArt({ ...plan, wares }, 'low').buildings.colors!);
  const glass = stall(['glass']);
  expect(stall(['glass', 'glass'])).toEqual(glass);
  expect(stall(['glass', 'silk'])).not.toEqual(glass);
});

it('extends the city silhouette with rank, preserving the smaller lagoon towns', () => {
  const city = planFor('gn-3164603');
  const village = planFor('gn-3173962');
  // The same lagoon tradition, in the city's own colours.
  expect(city.palette.flatRoof).toBe(village.palette.flatRoof);
  expect(city.palette.stone).toBe(village.palette.stone);
  expect(city.palette.plaster).not.toEqual(village.palette.plaster);
  expect(city.terraces).toBeGreaterThan(village.terraces);
  expect(city.halfWidth).toBeGreaterThan(village.halfWidth);
  expect(city.streets.name).not.toBe(village.streets.name);
});

it('cuts through both quay slabs and lays a deck at each walkable bridge on either bank', () => {
  for (const id of ['gn-3164603', 'gn-3178784']) {
    const plan = planFor(id);
    const { x } = plan.streets.canal!;
    for (const mode of ['sea', 'high'] as const) {
      const p = townArt(plan, mode).buildings.positions!;
      // Masonry emits four unshared vertices per face. Check for a horizontal
      // surface at foot height over the middle of the waterway.
      const covered = (z: number) => {
        for (let i = 0; i < p.length; i += 12) {
          const y = p[i + 1]!;
          if (Math.abs(y) > 0.08 || p[i + 4] !== y || p[i + 7] !== y || p[i + 10] !== y) continue;
          const xs = [p[i]!, p[i + 3]!, p[i + 6]!, p[i + 9]!];
          const zs = [p[i + 2]!, p[i + 5]!, p[i + 8]!, p[i + 11]!];
          if (Math.min(...xs) <= x && Math.max(...xs) >= x && Math.min(...zs) <= z && Math.max(...zs) >= z) return true;
        }
        return false;
      };
      expect([-2, 3, 10, 17, 23].map(covered), id + ' ' + mode).toEqual([false, true, false, true, false]);
    }
  }
});
