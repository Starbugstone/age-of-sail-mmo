import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import manifest from '@shared/data/world/mediterranean/manifest.json';
import data from '@shared/data/world/mediterranean/points-of-interest.json';
import { Coast, distance, inChart, ports } from './geography';
import { pointOfInterestLabels, pointsOfInterest, pointsOfInterestNear } from './pointsOfInterest';
import { Fairways, hazard } from './navigation';
import { quayMargin } from './cityHills';
import { hillsOver } from './relief';
import { footing } from './settlementArt';

const bytes = gunzipSync(
  readFileSync(new URL('../../../../../shared/data/world/mediterranean/shore.bin', import.meta.url)),
);
const coast = new Coast(new Int32Array(bytes.buffer, bytes.byteOffset, bytes.byteLength / 4));
const land = { shore: (x: number, z: number) => coast.signedDistance(x, z), ground: () => 4, hills: hillsOver(coast) };

/** Metres from the sea. The chart measures 512 m at most, so look farther by hand. */
function toSea(x: number, z: number) {
  const near = land.shore(x, z);
  if (near < 511) return near;
  for (let r = 600; r < 4000; r += 100)
    for (let i = 0; i < 32; i++)
      if (land.shore(x + r * Math.sin((i * Math.PI) / 16), z + r * Math.cos((i * Math.PI) / 16)) < 0) return r;
  return Infinity;
}

describe('points of interest', () => {
  it('have unique ids and names, a known kind and a short factual description', () => {
    expect(new Set(pointsOfInterest.map((p) => p.id)).size).toBe(pointsOfInterest.length);
    expect(new Set(pointsOfInterest.map((p) => p.name)).size).toBe(pointsOfInterest.length);
    for (const p of pointsOfInterest) {
      expect(p.id, p.id).toMatch(/^[a-z0-9-]+$/);
      expect(pointOfInterestLabels[p.kind], p.id).toBeTruthy();
    }
    for (const p of data.places) {
      expect(p.blurb.length, p.id).toBeGreaterThan(20);
      expect(p.blurb.length, p.id).toBeLessThan(200);
      expect(p.accuracy.length, p.id).toBeGreaterThan(10);
      expect(p.source, p.id).toMatch(/^https:\/\//);
    }
    expect(pointsOfInterest.filter((p) => p.kind === 'lighthouse').length).toBeGreaterThanOrEqual(10);
  });

  it('stand on dry land near the sea, close to where they really are', () => {
    const east = 111320 * Math.cos((manifest.originLat * Math.PI) / 180);
    for (const p of data.places) {
      expect(inChart(p.pos.x, p.pos.z), p.id).toBe(true);
      expect(land.shore(p.pos.x, p.pos.z), p.id).toBeGreaterThan(5);
      expect(toSea(p.pos.x, p.pos.z), p.id).toBeLessThan(2500);
      const real = { x: (p.lon - manifest.originLon) * east, z: (p.lat - manifest.originLat) * 111320 };
      // A landmark that its town already draws stands with the town, and says so.
      expect(distance(p.pos, real), p.id).toBeLessThan(p.form === 'landmark' ? 4000 : 260);
      if (distance(p.pos, real) > 45) expect(p.accuracy, p.id).toMatch(/Moved|km from its real place/);
    }
  });

  it('have water nearby that a course can end at, reached from the nearest port', () => {
    const raw = gunzipSync(
      readFileSync(new URL('../../../../../shared/data/world/mediterranean/lanes.bin', import.meta.url)),
    );
    const lanes = new Fairways(new Int32Array(raw.buffer, raw.byteOffset, raw.byteLength / 4));
    for (const p of pointsOfInterest) {
      expect(hazard(coast, p.approach), p.id).toBeNull();
      expect(coast.signedDistance(p.approach.x, p.approach.z), p.id).toBeLessThan(-290);
      expect(distance(p.approach, p.pos), p.id).toBeLessThan(2300);
      const port = [...ports].sort((a, b) => distance(a, p.pos) - distance(b, p.pos))[0]!;
      expect(lanes.plan(coast, port.town.approach, p.approach), p.id + ' from ' + port.town.name).toHaveProperty(
        'stops',
      );
    }
  }, 60000);

  it('keep all of their walls out of the water and off the quays', () => {
    for (const p of pointsOfInterest) {
      if (p.form === 'landmark') {
        expect(ports.some((port) => port.town.id === p.town)).toBe(true);
        expect(p.lampM).toBeGreaterThan(20);
        continue;
      }
      const at = footing(land, p);
      expect(distance(at, p.pos), p.id).toBeLessThan(130);
      const reach = p.kind === 'fort' ? at.size * 1.3 : 5;
      for (let i = 0; i < 12; i++)
        expect(
          land.shore(at.x + reach * Math.sin((i * Math.PI) / 6), at.z + reach * Math.cos((i * Math.PI) / 6)),
          p.id,
        ).toBeGreaterThan(0);
      for (const port of ports)
        if (distance(port, at) < 260) expect(quayMargin(port, at.x, at.z), p.id).toBeGreaterThan(4);
    }
  });

  it('lists the nearest places first', () => {
    const near = pointsOfInterestNear(pointsOfInterest[0]!.pos, 300000);
    expect(near[0]!.place).toBe(pointsOfInterest[0]);
    expect(near.map((p) => p.range)).toEqual(near.map((p) => p.range).sort((a, b) => a - b));
  });
});
