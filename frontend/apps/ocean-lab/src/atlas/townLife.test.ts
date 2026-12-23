import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import { Scene } from '@babylonjs/core/scene';
import { expect, it } from 'vitest';
import type { Vec2 } from '@aos/contracts';
import { Masonry } from '../port/masonry';
import { moments, portMoment } from './portMoments';
import { ports } from './geography';
import { dressStretch, harbourLife, type QuayStage } from './quayLife';
import { act, Cast, craft, Glows, person, squareRigger } from './townLife';
import { townLife } from './townLifeMaterial';
import { styles } from './townStyles';

const flat = (center: Vec2): QuayStage & { lamps: number[][] } => {
  const lamps: number[][] = [];
  const m = new Masonry();
  return {
    m,
    tiers: [m, m, m],
    glass: new Masonry(),
    cast: new Cast(),
    glows: new Glows(),
    palette: styles.venetian,
    center,
    surface: (_, z) => (z > 0 ? 1.6 : -4),
    seabed: (_, z) => (z > -5 ? 1 : -6),
    lamp: (...lamp) => lamps.push(lamp),
    lamps,
  };
};
const venice = ports.find((p) => p.town.name === 'Venice')!;
const berth = { x: 0, z: 0, headingRad: 0, halfWidth: 106, seed: 42, country: 'IT' };

it('keeps the anchor and the way of a figure beside every one of its vertices', () => {
  const cast = new Cast();
  cast.add(1, 'walk', [5, 1, 7], 0.25, [3, 0, 4, 0.05], (m) => person(m, 0.4, 0xff0000));
  cast.add(0, 'moored', [9, 0, 2], 0.5, [1, 0.04, 0, 0], (m) =>
    craft(m, { length: 9, beam: 3, rail: 1, hull: 0x885533, strake: 0xaa3322, rig: 'lateen' }),
  );
  const { positions, colors, anchors, paths, quads } = cast.pack();
  // Low draws the boat alone: tiers follow one another in the buffer, whatever order they came in.
  expect(quads[0]).toBeGreaterThan(40);
  expect(quads[1]).toBe(positions.length / 12);
  expect([...anchors.slice(0, 4)]).toEqual([9, 0, 2, 0.5]);
  expect(colors[3]).toBe(act.moored);
  expect([...anchors.slice(-4)]).toEqual([5, 1, 7, 0.25]);
  expect([...paths.slice(-4)].map((v) => +v.toFixed(3))).toEqual([3, 0, 4, 0.05]);
  expect(colors.at(-1)).toBe(act.walk);
  expect(anchors.length).toBe((positions.length / 3) * 4);
});

it('draws people and ships of a believable size, with their feet on the ground', () => {
  const size = (draw: (m: Masonry) => void) => {
    const m = new Masonry();
    draw(m);
    const { positions } = Masonry.pack([m]);
    const y = positions.filter((_, i) => i % 3 === 1);
    return [y.reduce((a, b) => Math.min(a, b)), y.reduce((a, b) => Math.max(a, b)), m.quads];
  };
  for (const r of [0.05, 0.3, 0.55, 0.9]) {
    const [foot, crown, quads] = size((m) => person(m, r, 0x336699));
    expect(foot).toBeGreaterThan(-0.05);
    expect(crown).toBeGreaterThan(2);
    expect(crown).toBeLessThan(3.1);
    expect(quads).toBeLessThan(68);
  }
  const [keel, truck, quads] = size((m) => squareRigger(m, 32, 0xc7913f, 0xaa2222, true));
  expect(keel).toBeLessThan(0);
  expect(truck).toBeGreaterThan(28);
  expect(quads).toBeLessThan(420);
});

it('fills the same quay in the same way from every tile, and floats every boat', () => {
  const draw = () => {
    const stage = flat({ x: 0, z: 0 });
    harbourLife(stage, { rank: 1, country: 'IT', style: 'venetian' }, berth);
    return { ...stage.cast.pack(), figures: stage.cast.figures, lamps: stage.lamps };
  };
  const a = draw(),
    b = draw();
  expect(a.anchors).toEqual(b.anchors);
  expect(a.figures).toBeGreaterThan(150);
  expect(a.lamps.length).toBeGreaterThan(10);
  for (let i = 0; i < a.anchors.length; i += 4) {
    const role = a.colors[i + 3]!,
      z = a.anchors[i + 2]!;
    if (role === act.moored || role === act.sail) expect(z).toBeLessThan(-6);
    if (role === act.walk || role === act.stand) expect(z).toBeGreaterThan(-5);
  }
  // Low keeps a crowd worth looking at.
  expect(a.quads[0]!).toBeGreaterThan(a.quads[2]! * 0.15);
  expect(a.quads[2]!).toBeLessThan(34000);
});

it('dresses an outer quay with people on the stones, boats afloat and stairs left clear of them', () => {
  const stage = flat({ x: 0, z: 0 });
  const taken = (i: number) => i % 3 === 0;
  for (let i = 0; i < 120; i++) {
    const quads = stage.m.quads;
    dressStretch(
      stage,
      { rank: 1, country: 'IT', style: 'venetian' },
      { x: 8 * i, z: 0, nx: 0, nz: 1, length: 8 },
      taken(i),
    );
    expect(stage.m.quads).toBeGreaterThan(quads);
  }
  const { anchors, colors } = stage.cast.pack();
  const berths = new Set<number>();
  let dry = Infinity,
    wet = -Infinity;
  for (let i = 0; i < anchors.length; i += 4)
    if (colors[i + 3] === act.moored) {
      wet = Math.max(wet, anchors[i + 2]!);
      berths.add(Math.round(anchors[i]! / 8));
    } else dry = Math.min(dry, anchors[i + 1]!);
  expect(wet).toBeLessThan(-5);
  expect(dry).toBeGreaterThan(1.3);
  expect([...berths].filter(taken)).toEqual([]);
  expect(berths.size).toBeGreaterThan(30);
  expect(berths.size).toBeLessThan(76);
  expect(stage.lamps.length).toBeGreaterThan(8);
});

it('gives each great port a scene of its own', () => {
  const great = ports.filter((p) => p.town.rank === 1);
  for (const { town } of great) expect(moments[town.id], town.name).toBeDefined();
  const stage = flat({ x: 0, z: 0 });
  portMoment(stage, venice.town.id, berth);
  // Gondolas, the barge at her anchor and the rockets of the feast.
  expect(stage.cast.figures).toBeGreaterThan(8);
  expect(stage.glows.pack().anchors.every(Number.isFinite)).toBe(true);
});

it('draws the lamps and smoke of a town on every preset', () => {
  const engine = new NullEngine();
  const scene = new Scene(engine);
  const list = new Glows();
  list.add('lamp', [0, 4, 0], 1, 1);
  list.rest();
  list.add('smoke', [9, 4, 0], 1, 1);
  const data = list.pack();
  const light = { environment: { wind: { speedMs: 5, fromRad: 0 }, timeOfDayHours: 21 }, lampLevel: 1 };
  const life = townLife(scene, light as never, { timeSec: 0 } as never);
  const glows = life.glows(data, new TransformNode('land', scene));
  const mesh = scene.getMeshByName('Lamps and smoke')!;
  for (const [quality, discs] of [
    ['low', 1],
    ['medium', 2],
    ['high', 2],
  ] as const) {
    glows.setQuality(quality);
    expect(mesh.subMeshes[0]!.indexCount, quality).toBe(6 * discs);
    // The transparent pass sorts by these bounds and throws without them.
    expect(mesh.subMeshes[0]!.getBoundingInfo(), quality).toBeDefined();
  }
  engine.dispose();
});
