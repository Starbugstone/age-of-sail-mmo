import { describe, expect, it } from 'vitest';
import { Masonry } from '../port/masonry';
import { districts } from '../port/district';
import { cityHills } from './cityHills';
import type { ElevationAt } from './coastalDem';
import { distance, ports } from './geography';
import { drawMonument, monumentRoom, type Monument } from './monuments';
import { surveyLand } from './relief';
import { coloursOf, placeMonuments, styleOf } from './settlement';
import type { Stand } from './shoreArt';
import { coast, grid, survey } from './testLand';

let dem: ElevationAt;
const land = surveyLand(coast, grid, () => dem);
const homes = ports.filter((p) => p.town.rank === 1);
const profile = (id: string) => districts.ports[id]!;

function draw(spec: Monument, lod: Stand['lod']) {
  const m = new Masonry(),
    glass = new Masonry();
  let lamps = 0;
  const port = homes[0]!;
  drawMonument(
    {
      m,
      glass,
      palette: coloursOf({ town: port.town.id, style: styleOf(port.town) }),
      style: styleOf(port.town),
      ground: (x, z) => 0.02 * x - 0.01 * z,
      lod,
      seed: 0.4,
      lamp: () => void lamps++,
      smoke: () => {},
    },
    spec,
    -2,
  );
  return { m, glass, lamps, quads: m.quads };
}

describe('the skylines of the home ports', () => {
  it('give each of the 32 cities its own set of monuments, walls and colours', () => {
    expect(homes).toHaveLength(32);
    const seen = new Set<string>();
    for (const { town } of homes) {
      const { skyline, paint, form } = profile(town.id);
      expect(skyline!.length, town.name).toBeGreaterThanOrEqual(4);
      expect(new Set(skyline!.map((m) => m.kind)).size, town.name).toBeGreaterThanOrEqual(3);
      expect(form?.storeys, town.name).toBeGreaterThan(1);
      seen.add(paint!.plaster!.join());
      seen.add(skyline!.map((m) => m.kind + (m.tower ?? '') + (m.crag ? '^' : '')).join());
    }
    expect(seen.size).toBe(64);
  });

  it('stand on dry ground, clear of each other, and hardly any is left out', () => {
    let asked = 0,
      found = 0;
    for (const port of homes) {
      dem = survey(port);
      const { skyline } = profile(port.town.id);
      const placed = placeMonuments(land, port);
      asked += skyline!.length;
      found += placed.length;
      expect(placed.length, port.town.name).toBeGreaterThanOrEqual(skyline!.length - 1);
      for (const [i, a] of placed.entries()) {
        expect(land.shore(a.x, a.z), a.monument!.name).toBeGreaterThan(8);
        for (const b of placed.slice(i + 1))
          expect(distance(a, b), `${a.monument!.name}, ${b.monument!.name}`).toBeGreaterThan(
            0.85 * Math.max(monumentRoom(a.monument!), monumentRoom(b.monument!)),
          );
      }
    }
    expect(found).toBeGreaterThanOrEqual(asked - 2);
  }, 60000);

  it('raise the same hill whichever way it is approached, level on top and gone at the water', () => {
    const shore = (x: number, z: number) => coast.signedDistance(x, z);
    const piraeus = homes.find((p) => p.town.name === 'Athens (Piraeus)')!;
    const [one, two] = [cityHills(shore), cityHills(shore)];
    for (const port of [...homes].reverse()) two.of(port);
    const [hill] = one.of(piraeus);
    expect(hill).toBeDefined();
    expect(two.of(piraeus)).toEqual(one.of(piraeus));
    const { x, z, high, top, run } = hill!;
    for (let k = 0; k < 8; k++) {
      const at = (r: number) =>
        one.lift(x + r * Math.sin((k * Math.PI) / 4), z + r * Math.cos((k * Math.PI) / 4), 3, 400);
      expect(at(top * 0.9)).toBeCloseTo(high, 0);
      expect(at(top + run * 1.5)).toBe(3);
      let last = Infinity;
      for (let r = top; r < top + run * 1.4; r += 4) {
        expect(at(r)).toBeLessThanOrEqual(last + 0.8);
        last = at(r);
      }
    }
    expect(one.lift(x, z, 0.5, 5)).toBe(0.5);
  });

  it('draw every monument with finite walls, and cheaply from far off', () => {
    const heavy: string[] = [];
    for (const { town } of homes)
      for (const spec of profile(town.id).skyline!) {
        const [near, across, far] = ([0, 1, 2] as const).map((lod) => draw(spec, lod));
        const { positions } = Masonry.pack([near!.m]);
        expect(positions.length, spec.name).toBeGreaterThan(0);
        expect(positions.every(Number.isFinite), spec.name).toBe(true);
        expect(across!.quads, spec.name).toBeLessThanOrEqual(near!.quads);
        expect(far!.quads, spec.name).toBeLessThanOrEqual(across!.quads);
        if (near!.quads > 4200 || far!.quads > 1600)
          heavy.push(`${town.name}: ${spec.name} ${near!.quads}/${far!.quads}`);
      }
    expect(heavy).toEqual([]);
  });

  it('light the windows and doors of the great buildings after dark', () => {
    for (const { town } of homes)
      for (const spec of profile(town.id).skyline!.filter((m) => ['church', 'cathedral', 'mosque'].includes(m.kind))) {
        const { m, glass, lamps } = draw(spec, 0);
        expect(lamps, spec.name).toBeGreaterThanOrEqual(2);
        expect(glass.quads, spec.name).toBeGreaterThan(0);
        expect(glass.quads, spec.name).toBeLessThan(2 * m.openings.length);
      }
  });
});
