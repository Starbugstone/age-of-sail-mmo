import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { describe, it, expect } from 'vitest';
import atlas from '@shared/data/world/mediterranean/atlas.json';
import manifest from '@shared/data/world/mediterranean/manifest.json';
import { HULLS, shallowest, currentDraft } from '@aos/sailing-model';
import { clipRing, Coast, ports, spawn, nearestPort } from './geography';
import { elevation, relief, side, step } from './relief';

describe('the sailing chart', () => {
  const sea = new Coast();
  const mesh = new Coast(true);
  const grid = gunzipSync(readFileSync(new URL('./elevation.bin', import.meta.url)));
  it('clips distant coastlines without losing a crossing whose ends are both off screen', () => {
    const ring = [
      { x: -100, z: -30 },
      { x: 100, z: -30 },
      { x: 100, z: 20 },
      { x: -100, z: 20 },
      { x: -100, z: -30 },
    ];
    const clipped = clipRing(ring, { x: 10, z: 16 }, 8);
    expect(clipped).toHaveLength(4);
    expect(clipped).toEqual(
      expect.arrayContaining([
        { x: 2, z: 8 },
        { x: 18, z: 8 },
        { x: 18, z: 20 },
        { x: 2, z: 20 },
      ]),
    );
    expect(clipRing(ring, { x: 10, z: 40 }, 8)).toEqual([]);
  });
  it('distinguishes the Venetian lagoon from the foothills of Etna', () => {
    expect(grid.length).toBe(2641 * 1081);
    expect(elevation(grid, spawn.pos.x, spawn.pos.z)).toBeLessThan(8);
    expect(elevation(grid, 0, -111320)).toBeCloseTo(484, -1);
  });
  it('keeps town markers at the gazetteer coordinates and quay centres on the chart shoreline', () => {
    const east = 111320 * Math.cos((manifest.originLat * Math.PI) / 180);
    for (const { town, x, z } of ports) {
      expect(Math.abs(town.pos.x - (town.lon - manifest.originLon) * east), town.id).toBeLessThanOrEqual(0.5);
      expect(Math.abs(town.pos.z - (town.lat - manifest.originLat) * 111320), town.id).toBeLessThanOrEqual(0.5);
      expect(Math.abs(sea.signedDistance(x, z)), town.id).toBeLessThan(1);
    }
  });
  it('places every landing on land and its approach in clear water', () => {
    for (const place of [...atlas.towns, ...atlas.sites]) {
      expect(sea.signedDistance(place.landing.x, place.landing.z), place.id).toBeGreaterThan(18);
      expect(sea.signedDistance(place.approach.x, place.approach.z), place.id).toBeLessThan(-18);
    }
    const hull = HULLS['hero-merchant']!;
    for (const port of ports)
      expect(shallowest(sea, hull, port.town.approach, port.headingRad).depth, port.town.name).toBeGreaterThan(
        currentDraft(hull, 0),
      );
  });
  it('respects the same western chart edge as the server', () => {
    expect(sea.elevationAt(-1929721, -200000)).toBeGreaterThan(0);
    expect(sea.elevationAt(-1929719, -200000)).toBeLessThan(0);
  });
  it('starts on the Venice approach facing the quay', () => {
    const p = nearestPort(spawn.pos);
    expect(p.town.id).toBe('gn-3164603');
    expect(spawn.pos).toEqual(p.town.approach);
    expect(spawn.headingRad).toBe(p.headingRad);
  });
  it('keeps the same depths and relief when the local mesh shifts', () => {
    const first = relief(spawn.pos, mesh, grid);
    const next = relief({ x: spawn.pos.x + 512, z: spawn.pos.z }, mesh, grid);
    let land = 0,
      water = 0;
    for (let i = 512 / step; i < side; i += 8)
      for (let j = 0; j < side; j += 8) {
        const h = first.heights[j * side + i]!;
        expect(next.heights[j * side + i - 512 / step]).toEqual(h);
        const x = spawn.pos.x + (i - (side - 1) / 2) * step,
          z = spawn.pos.z + (j - (side - 1) / 2) * step;
        if (h > 0) {
          land++;
          expect(sea.onLand(x, z)).toBe(true);
        } else {
          water++;
          expect(h).toBeCloseTo(sea.elevationAt(x, z), 4);
        }
      }
    expect(Math.min(land, water)).toBeGreaterThan(100);
  });
});
