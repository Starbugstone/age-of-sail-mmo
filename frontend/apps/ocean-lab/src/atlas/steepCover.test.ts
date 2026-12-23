import { expect, it } from 'vitest';
import { horizon } from './coastalMesh';
import { ports } from './geography';
import {
  enclosure,
  lie,
  maquis,
  shelter,
  steepCover,
  steepCoverGlsl,
  terrace,
  terraceReach,
  terraceTowns,
  terraceWall,
  townReach,
} from './steepCover';

const slope = {
  thicket: 0.16,
  bush: 0,
  stand: 0,
  fold: 0,
  spur: 0,
  north: 0,
  lush: 0,
  up: 0.7,
  terrace: 0,
  talus: 0,
  courtyard: 0,
};
const bench = { town: 1, wash: 0.5, up: 0.82, altitude: 80, fold: 0, talus: 0, courtyard: 0 };

it('finds a fold only where the ground rises on both sides of one axis', () => {
  // A ravine running north: walls east and west, the head of the valley to the north.
  expect(shelter(0.5, 0.6, 0.4, 0)).toBe(0.5);
  // A plain slope and the crest of a spur see higher ground on one side at most.
  expect(shelter(0, 0, 0.7, 0)).toBe(0);
  expect(shelter(0.9, 0, 0.7, 0)).toBe(0);
  expect(shelter(3, 4, 0, 0)).toBe(1);

  const ravine = lie(shelter(0.5, 0.6, 0.4, 0), enclosure(0.5, 0.6, 0.4, 0), 180);
  const crest = lie(shelter(0, 0, 0.2, 0), enclosure(0, 0, 0.2, 0), 180);
  const face = lie(shelter(0.45, 0, 0.45, 0), enclosure(0.45, 0, 0.45, 0), 180);
  expect(ravine).toEqual({ fold: 1, spur: 0 });
  expect(crest.fold).toBe(0);
  expect(crest.spur).toBeGreaterThan(0.6);
  // An even hillside is neither: it keeps most of its cover.
  expect(face.fold).toBe(0);
  expect(face.spur).toBeLessThan(0.1);
  // A flat by the sea has an open sky as well, and is no spur.
  expect(lie(0, 0, 3).spur).toBe(0);
  expect(lie(0, 0, steepCover.plain[1]).spur).toBe(1);
});

it('keeps scrub to steep ground, thick in folds and on north faces, thin on spurs and in dry country', () => {
  const open = maquis(slope);
  expect(open).toBeGreaterThan(0);
  expect(open).toBeLessThan(0.3);
  expect(maquis({ ...slope, fold: 1 })).toBe(1);
  expect(maquis({ ...slope, north: 0.6 })).toBeGreaterThan(open);
  // A bush at the fringe, a gap inside a thin stand, and a closed core.
  expect(maquis({ ...slope, bush: 0.2 })).toBeGreaterThan(open);
  expect(maquis({ ...slope, north: 0.3, bush: -0.3 })).toBeLessThan(maquis({ ...slope, north: 0.3 }));
  expect(maquis({ ...slope, fold: 1, bush: -0.35 })).toBe(1);
  expect(maquis({ ...slope, spur: 1 })).toBe(0);
  expect(maquis({ ...slope, lush: 0.3 })).toBeGreaterThan(open);
  expect(maquis({ ...slope, lush: -0.5 })).toBe(0);
  // Ploughland, beaches and other flats keep their own cover. Sheer rock stays bare.
  for (const up of [1, 0.97, steepCover.maquisLean[1], steepCover.maquisHold[0], 0.2, 0])
    expect(maquis({ ...slope, fold: 1, up })).toBe(0);
  // Never on a quay district, a ledge or a shore stone.
  expect(maquis({ ...slope, fold: 1, courtyard: 1 })).toBe(0);
  expect(maquis({ ...slope, fold: 1, courtyard: 2 })).toBe(0);
  expect(maquis({ ...slope, fold: 1, talus: 1 })).toBe(0);
  expect(maquis({ ...slope, fold: 1, terrace: 1 })).toBeCloseTo(0.15, 9);
  let seed = 7;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < 4000; i++) {
    const value = maquis({
      thicket: 2 * random() - 1,
      bush: 2 * random() - 1,
      stand: 2 * random() - 1,
      fold: random(),
      spur: random(),
      north: 2 * random() - 1,
      lush: random() - 0.5,
      up: random(),
      terrace: random(),
      talus: Math.round(random()),
      courtyard: 3 * random() - 1,
    });
    expect(value).toBeGreaterThanOrEqual(0);
    expect(value).toBeLessThanOrEqual(1);
  }
});

it('cuts terraces into the slopes around a town and nowhere else', () => {
  expect(terrace(bench)).toBe(1);
  // Too flat to need a wall, too steep to hold one.
  for (const up of [1, steepCover.terraceFlat[1], steepCover.terraceSteep[0], 0.3])
    expect(terrace({ ...bench, up })).toBe(0);
  // Not on the beach, the quay district, the high pastures or loose stone.
  expect(terrace({ ...bench, altitude: 2 })).toBe(0);
  expect(terrace({ ...bench, altitude: steepCover.terraceLow[0] })).toBe(0);
  expect(terrace({ ...bench, altitude: steepCover.terraceHigh[1] })).toBe(0);
  expect(terrace({ ...bench, courtyard: 1 })).toBe(0);
  expect(terrace({ ...bench, talus: 1 })).toBe(0);
  // The ravine between two worked slopes keeps most of its wood.
  expect(terrace({ ...bench, fold: 1 })).toBeCloseTo(1 - steepCover.terraceFold, 9);
  // Fewer plots with distance, and none beyond the town's reach whatever the wash.
  let previous = 1;
  for (let i = 20; i >= 0; i--) {
    const value = terrace({ ...bench, town: i / 20 });
    expect(value).toBeLessThanOrEqual(previous);
    previous = value;
  }
  expect(previous).toBe(0);
  for (const wash of [0, 0.5, 1]) expect(terrace({ ...bench, town: 0, wash })).toBe(0);
  expect(terrace({ ...bench, town: 0.3, wash: 0.8 })).toBeGreaterThan(terrace({ ...bench, town: 0.3, wash: 0.2 }));
});

it('draws one wall per step and settles to the mean tone before the steps alias', () => {
  const { wall, seen } = steepCover;
  // Close by: wall at the foot of each step, tread above it.
  expect(terraceWall(12.15, 0.01)).toBe(1);
  expect(terraceWall(-3.85, 0.01)).toBe(1);
  expect(terraceWall(12.7, 0.01)).toBe(0);
  // The same step at any height on the hill.
  expect(terraceWall(40.2, 0.05)).toBeCloseTo(terraceWall(7.2, 0.05), 12);
  let mean = 0;
  for (let i = 0; i < 1000; i++) mean += terraceWall(5 + (i + 0.5) / 1000, 0.04) / 1000;
  expect(mean).toBeCloseTo(wall, 2);
  // Far away each step is narrower than a pixel: no lines, the same mean.
  for (const rung of [0.02, 0.31, 0.5, 0.99]) {
    expect(terraceWall(rung, seen[1])).toBe(wall);
    expect(terraceWall(rung, 3)).toBe(wall);
    const fading = terraceWall(rung, 0.35);
    expect(fading).toBeGreaterThanOrEqual(0);
    expect(fading).toBeLessThanOrEqual(1);
  }
});

it('hands the shader the nearest worked towns in patch metres, the same after a patch shift', () => {
  const amalfi = ports.find((p) => p.town.name === 'Amalfi')!;
  const snap = (n: number) => Math.round(n / 512) * 512;
  const center = { x: snap(amalfi.x), z: snap(amalfi.z) };
  const columns = terraceTowns(center, ports, horizon);
  expect(columns).toHaveLength(16);
  expect(columns.every(Number.isFinite)).toBe(true);
  // Amalfi fills the first column; a town reaches as far as its rank allows.
  expect(columns[0]).toBeCloseTo(amalfi.x - center.x, 3);
  expect(columns[1]).toBeCloseTo(amalfi.z - center.z, 3);
  expect(1 / columns[2]!).toBeCloseTo(terraceReach(amalfi.town.rank), 2);
  expect(columns[3]).toBe(1);
  expect(terraceReach(1)).toBeGreaterThan(terraceReach(4));
  const at = (x: number, z: number) => townReach(columns, x - center.x, z - center.z);
  expect(at(amalfi.x, amalfi.z)).toBeCloseTo(1, 6);
  expect(at(amalfi.x, amalfi.z + 600)).toBeGreaterThan(at(amalfi.x, amalfi.z + 1500));
  // The mask belongs to the chart: the same value from the next patch.
  const next = { x: center.x + 512, z: center.z - 512 };
  const shifted = terraceTowns(next, ports, horizon);
  for (const [x, z] of [
    [amalfi.x + 300, amalfi.z + 900],
    [amalfi.x - 1400, amalfi.z + 200],
  ] as const)
    expect(townReach(shifted, x - next.x, z - next.z)).toBeCloseTo(at(x, z), 5);
  // Open sea far from any town: empty columns, which add nothing anywhere.
  const empty = terraceTowns({ x: 0, z: 0 }, [], horizon);
  expect([...empty]).toEqual(new Array(16).fill(0));
  expect(townReach(empty, 100, -400)).toBe(0);
  expect(townReach(terraceTowns(center, ports.slice(0, 1), 0), 9e5, 9e5)).toBe(0);
});

it('writes the shared numbers into the shader source', () => {
  const { fold, rise, wall, pooled } = steepCover;
  expect(steepCoverGlsl.lie).toContain(`smoothstep(${fold[0]},${fold[1]},ridgeLight.z)`);
  expect(steepCoverGlsl.terrace).toContain(`altitude/${rise.toFixed(1)}`);
  expect(steepCoverGlsl.terrace).toContain(`mix(${wall},wall,seen)*`);
  expect(steepCoverGlsl.haze).toContain(`${pooled}*smoothstep(1100.0,5200.0,airDistance)`);
  // GLSL ES has no implicit conversion: every number carries a decimal point.
  for (const source of Object.values(steepCoverGlsl))
    expect(source.match(/(?<![\w.])\d+(?![\w.])/g)?.filter((n) => n !== '0' && n !== '4') ?? []).toEqual([]);
});
