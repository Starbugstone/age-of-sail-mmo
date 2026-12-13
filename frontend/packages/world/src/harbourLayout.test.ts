import { chimneyCap } from './hearths';
import { quayGeometry } from './quayCloth';
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { bedAt, hullFootprint, type HullDefinition, type Vec2 } from '@aos/contracts';
import hull from '@shared/data/ships/hero-merchant.json';
import manifest from '@shared/data/world/lab-region/manifest.json';
import { ElevationField, type Region } from './field';
import coaster from '@shared/data/ships/lateen-coaster.json';
import trader from '@shared/data/ships/three-mast-trader.json';
import gear from '@shared/data/sailing/anchor.json';
import { distanceToLanding, harbourLayouts, harbourObstruction, portPlaces } from './harbourLayout';

const bytes = readFileSync(new URL('../../../../shared/data/world/lab-region/tiles.bin', import.meta.url));
const field = new ElevationField(manifest as Region, Uint8Array.from(gunzipSync(bytes)).buffer);
const harbours = harbourLayouts(manifest.regionId, field);
const world = {
  bounds: field.bounds,
  elevationAt: field.elevationAt.bind(field),
  obstructionAt: (x: number, z: number) => harbourObstruction(harbours, x, z),
};

function footprintDepth(hull: HullDefinition, pos: Vec2, angle: number) {
  return Math.min(
    ...hullFootprint(hull).map(
      (p) =>
        -bedAt(
          world,
          pos.x + p.x * Math.cos(angle) + p.z * Math.sin(angle),
          pos.z - p.x * Math.sin(angle) + p.z * Math.cos(angle),
        ),
    ),
  );
}

it('locates the chimney at the centre of the highest face, independent of vertex order', () => {
  expect(chimneyCap([3, 5, 8, 2, 7, 0, 1, 1, 4, 0, 7, 0, 2, 7, 2, 0, 7, 2])).toEqual({ x: 1, y: 7, z: 1 });
});

describe.each(harbours)('$port.name landing', ({ port, dx, dz, parts, obstacles }) => {
  const position = (side: number, inland: number) => ({
    x: port.berth.x + dz * side + dx * inland,
    z: port.berth.z - dx * side + dz * inland,
  });
  it.each([hull, coaster, trader])(
    'keeps the entire $name swing envelope off structures and the loaded hull afloat alongside',
    (vessel) => {
      // Drop from any heading (half a length to the bow), swing anywhere on the cable,
      // and allow the hull another half length beyond the bounded centre.
      expect(distanceToLanding(harbours, port.harbour.x, port.harbour.z)).toBeGreaterThan(
        (gear.swingLengths + 1) * vessel.lengthM,
      );
      for (let deg = 0; deg < 360; deg++) {
        const a = (deg * Math.PI) / 180;
        const bow = {
          x: port.harbour.x + (vessel.lengthM / 2) * Math.sin(a),
          z: port.harbour.z + (vessel.lengthM / 2) * Math.cos(a),
        };
        expect(-field.elevationAt(bow.x, bow.z)).toBeLessThanOrEqual(gear.maxDepthM);
        const riding = { x: bow.x - vessel.lengthM * Math.sin(a), z: bow.z - vessel.lengthM * Math.cos(a) };
        expect(footprintDepth(vessel, riding, a)).toBeGreaterThan(vessel.draftLoadedM);
      }
      const a = (port.berth.headingDeg * Math.PI) / 180;
      expect(footprintDepth(vessel, port.berth, a)).toBeGreaterThan(vessel.draftLoadedM);
      // The entire keel line, expanded by the beam, has a fender gap on both sides.
      for (let m = -vessel.lengthM / 2; m <= vessel.lengthM / 2; m += 0.25) {
        expect(
          distanceToLanding(harbours, port.berth.x + m * Math.sin(a), port.berth.z + m * Math.cos(a)),
        ).toBeGreaterThan(vessel.beamM / 2 + 0.2);
      }
    },
  );
  it('seats every canopy post on the existing landing and anchors both pennants', () => {
    const layout = harbours.find((h) => h.port.id === port.id)!;
    const { positions, indices, weights, colors } = quayGeometry(layout);
    expect(weights.length * 2).toBe(colors.length);
    expect(Math.max(...indices)).toBe(positions.length / 3 - 1);
    const bases = new Set<string>(),
      hoists = new Set<string>();
    for (let i = 0; i < positions.length; i += 3) {
      const x = positions[i]!,
        y = positions[i + 1]!,
        z = positions[i + 2]!;
      const w = (i / 3) * 2;
      if (y === 1.65) {
        expect(harbourObstruction(harbours, x, z)).toBe(y);
        bases.add([x, z].join());
      }
      if (weights[w] === 0 && weights[w + 1] === -1) hoists.add([x, z].join());
    }
    expect(bases.size).toBeGreaterThan(30);
    expect(hoists.size).toBe(2);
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
  it('charts the town on land, the anchorage in the turning basin and the actual solid landing between them', () => {
    const mark = portPlaces(harbours).find((p) => p.id === port.id);
    if (mark?.kind !== 'port') throw new Error('Missing port');
    expect(mark.pos).toEqual(port.harbour);
    expect(mark.settlement).toEqual(port.pos);
    expect(field.elevationAt(mark.settlement.x, mark.settlement.z)).toBeGreaterThan(0);
    expect(parts.find(({ kind }) => kind === 'chapel' || kind === 'watchtower')).toMatchObject(mark.settlement);
    expect(mark.landing).toHaveLength(obstacles.length);
    mark.landing.forEach((ring, i) => {
      const box = obstacles[i]!;
      expect(ring).toHaveLength(4);
      for (const point of ring) {
        const east = point.x - port.quay.x;
        const north = point.z - port.quay.z;
        expect(Math.abs(east * dz - north * dx - box.side)).toBeCloseTo(box.width / 2);
        expect(Math.abs(east * dx + north * dz - box.inland)).toBeCloseTo(box.length / 2);
      }
    });
  });
  it('keeps the fender line beside the deep-water jetty', () => {
    for (let side = -75; side <= 0; side++) {
      const along = position(side, 0);
      expect(bedAt(world, along.x, along.z)).toBeLessThan(-hull.draftLoadedM - 1);
    }
    const quay = position(0, 8);
    expect(world.elevationAt(quay.x, quay.z)).toBeLessThan(-hull.draftLoadedM);
    expect(bedAt(world, quay.x, quay.z)).toBeGreaterThan(0);
  });
});
