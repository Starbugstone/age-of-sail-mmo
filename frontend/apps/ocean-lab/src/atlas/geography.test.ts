import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { describe, it, expect } from 'vitest';
import atlas from '@shared/data/world/mediterranean/atlas.json';
import manifest from '@shared/data/world/mediterranean/manifest.json';
import { HULLS, shallowest, currentDraft } from '@aos/sailing-model';
import { clipRing, Coast, ports, spawn, nearestPort } from './geography';
import { elevation, relief, side, step } from './relief';

describe('the sailing chart', () => {
  const bytes = gunzipSync(
    readFileSync(new URL('../../../../../shared/data/world/mediterranean/shore.bin', import.meta.url)),
  );
  const sea = new Coast(new Int32Array(bytes.buffer, bytes.byteOffset, bytes.byteLength / 4));
  const mesh = sea;
  const grid = gunzipSync(readFileSync(new URL('./elevation.bin', import.meta.url)));
  it('sounds the same depth over the flat bed as from the measured distance to shore', () => {
    const from = ports.find(({ town }) => town.name === 'Venice')!.town.approach;
    const passage = Array.from({ length: 160 }, (_, i) => ({ x: from.x + i * 30, z: from.z - i * 22 }));
    const shore = passage.map((p) => sea.signedDistance(p.x, p.z));
    const shoal = shore.filter((d) => d > -320).length;
    expect(shoal).toBeGreaterThan(5);
    expect(shoal).toBeLessThan(150);
    passage.forEach((p, i) => {
      const d = shore[i]!;
      expect(sea.elevationAt(p.x, p.z)).toBeCloseTo(d < 0 ? Math.max(-80, d * 0.25) : d * 0.15, 6);
    });
  });
  it('measures the nearest shore whatever was sounded before', () => {
    let seed = 7;
    const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    for (const name of ['Venice', 'Dubrovnik', 'Naples']) {
      const { x, z } = ports.find(({ town }) => town.name === name)!;
      for (let i = 0; i < 90; i++) {
        // Short steps, long jumps and back: the last sounding bounds the search for the next.
        const reach = i % 3 ? 60 : 6000;
        const p = { x: x + (random() - 0.5) * reach, z: z + (random() - 0.5) * reach };
        let nearest = 512;
        for (const ring of sea.localRings(p, 600))
          for (let n = 1; n < ring.length; n++) {
            const a = ring[n - 1]!,
              dx = ring[n]!.x - a.x,
              dz = ring[n]!.z - a.z;
            const t = ((p.x - a.x) * dx + (p.z - a.z) * dz) / (dx * dx + dz * dz || 1);
            const along = Math.min(1, Math.max(0, t));
            nearest = Math.min(nearest, Math.hypot(p.x - a.x - along * dx, p.z - a.z - along * dz));
          }
        expect(Math.abs(sea.signedDistance(p.x, p.z))).toBeCloseTo(nearest, 6);
      }
    }
  });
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
      expect(sea.onLand(town.pos.x, town.pos.z), town.name).toBe(true);
      expect(Math.hypot(x - town.pos.x, z - town.pos.z), town.name).toBeLessThan(town.rank === 4 ? 902 : 4700);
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
    expect(Math.cos(spawn.headingRad - p.headingRad)).toBeCloseTo(1, 10);
  });
  it('draws the lagoon channels and islands on the same side of the waterline as the 3D shore', () => {
    const center = spawn.pos;
    const rings = [...sea.localRings(center, 3000)].map((r) => clipRing(r, center, 3000));
    const patch = relief(center, mesh, grid);
    const count = rings.reduce((n, r) => n + r.length, 0);
    expect(count).toBeGreaterThan(200);
    for (let i = 0; i < side; i += 8)
      for (let j = 0; j < side; j += 8) {
        const x = center.x + (i - (side - 1) / 2) * step;
        const z = center.z + (j - (side - 1) / 2) * step;
        let dry = false;
        for (const ring of rings)
          for (let k = 0; k < ring.length; k++) {
            const a = ring[k]!,
              b = ring[(k + 1) % ring.length]!;
            if (a.z > z !== b.z > z && x < a.x + ((z - a.z) * (b.x - a.x)) / (b.z - a.z)) dry = !dry;
          }
        const h = patch.heights[j * side + i]!;
        if (h !== 0) expect(h > 0).toBe(dry);
      }
  });
  it('keeps relief close to measured heights on the mountain above Kotor', () => {
    const center = {
      x: (18.784166666666668 - manifest.originLon) * 111320 * Math.cos((manifest.originLat * Math.PI) / 180),
      z: (42.435 - manifest.originLat) * 111320,
    };
    // A constant surface isolates the height added by the renderer from the source slope.
    const { heights } = relief(center, mesh, grid, () => 992.25);
    let error = 0;
    for (let j = 100; j <= 156; j++)
      for (let i = 100; i <= 156; i++) error = Math.max(error, Math.abs(heights[j * side + i]! - 992.25));
    expect(error).toBe(0);
  });
  it('keeps the same depths and relief when the local mesh shifts', { tags: 'slow' }, () => {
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
