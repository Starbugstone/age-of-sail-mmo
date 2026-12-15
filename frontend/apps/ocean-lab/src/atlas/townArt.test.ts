import { expect, it } from 'vitest';
import atlas from '@shared/data/world/mediterranean/atlas.json';
import { waterfront } from '../port/waterfront';
import { townPlan } from './town';
import { townArt } from './townArt';

const planFor = (id: string) => townPlan(atlas.towns.find((t) => t.id === id)!);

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

it('extends the city silhouette with rank, preserving the smaller lagoon towns', () => {
  const city = planFor('gn-3164603');
  const village = planFor('gn-3173962');
  expect(city.palette).toBe(village.palette);
  expect(city.terraces).toBeGreaterThan(village.terraces);
  expect(city.halfWidth).toBeGreaterThan(village.halfWidth);
  expect(city.streets.name).not.toBe(village.streets.name);
});
