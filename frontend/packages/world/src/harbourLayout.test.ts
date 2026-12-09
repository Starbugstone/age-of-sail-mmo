import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { bedAt } from '@aos/contracts';
import hull from '@shared/data/ships/hero-merchant.json';
import manifest from '@shared/data/world/lab-region/manifest.json';
import { ElevationField, type Region } from './field';
import { harbourLayouts, harbourObstruction, portPlaces } from './harbourLayout';

const bytes = readFileSync(new URL('../../../../shared/data/world/lab-region/tiles.bin', import.meta.url));
const field = new ElevationField(manifest as Region, Uint8Array.from(gunzipSync(bytes)).buffer);
const harbours = harbourLayouts(manifest.regionId, field);
const world = {
  bounds: field.bounds,
  elevationAt: field.elevationAt.bind(field),
  obstructionAt: (x: number, z: number) => harbourObstruction(harbours, x, z),
};

describe.each(harbours)('$port.name landing', ({ port, dx, dz, parts }) => {
  const position = (side: number, inland: number) => ({
    x: port.harbour.x + dz * side + dx * inland,
    z: port.harbour.z - dx * side + dz * inland,
  });
  it('keeps the paving above the bank across each tread', () => {
    const treads = parts.filter((p) => p.kind === 'terrace' && p.width === 2.17);
    expect(treads.length).toBeGreaterThan(0);
    let leastClearance = Infinity;
    for (const p of treads) {
      for (let row = 0; row <= 10; row++) {
        for (let col = 0; col <= 10; col++) {
          const u = (col / 10 - 0.5) * p.width,
            v = (row / 10 - 0.5) * p.length;
          const x = p.x + Math.cos(p.angle) * u + Math.sin(p.angle) * v;
          const z = p.z - Math.sin(p.angle) * u + Math.cos(p.angle) * v;
          leastClearance = Math.min(leastClearance, p.y - field.elevationAt(x, z));
        }
      }
    }
    expect(leastClearance).toBeGreaterThan(0.08);
  });
  it('places the chart mark in the turning basin and keeps the fender line beside the deep-water jetty', () => {
    expect(portPlaces(manifest.regionId).find((p) => p.id === port.id)?.pos).toEqual(port.harbour);
    for (let side = -75; side <= 0; side++) {
      const along = position(side, 13);
      expect(bedAt(world, along.x, along.z)).toBeLessThan(-hull.draftLoadedM - 1);
    }
    const quay = position(0, 21);
    expect(world.elevationAt(quay.x, quay.z)).toBeLessThan(-hull.draftLoadedM);
    expect(bedAt(world, quay.x, quay.z)).toBeGreaterThan(0);
  });
});
