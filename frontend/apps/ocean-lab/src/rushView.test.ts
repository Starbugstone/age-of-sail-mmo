import { ArcRotateCamera } from '@babylonjs/core/Cameras/arcRotateCamera';
import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { Vector3, Matrix } from '@babylonjs/core/Maths/math.vector';
import { Scene } from '@babylonjs/core/scene';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import { hullSeparation } from '@aos/contracts';
import { fleet, patrol, type Encounter } from '@aos/trade-lab';
import { expect, it } from 'vitest';
import { chooseSpan, railStations, type Span } from './rushRails';
import { createRushView } from './rushView';

const trader = fleet['three-mast-trader'];

it.each(Object.values(fleet))('spreads the lines along facing rails even at an oblique approach to $id', (hull) => {
  const from = railStations(trader),
    to = railStations(hull);
  const a = { id: 'player', hull, state: { pos: { x: 0, z: 0 }, headingRad: 0 } };
  const b = { id: 'pirate', hull: trader, state: { pos: { x: 0, z: 0 }, headingRad: 0 } };
  for (const p of to) {
    p.point.copyFrom(p.local);
    p.normal.copyFrom(p.out);
  }
  let maxDepth = 0;
  for (let h = 0; h < 16; h++)
    for (let k = 0; k < 16; k++)
      for (const gap of [0, 3, 6, 10]) {
        const heading = (h * Math.PI) / 8,
          bearing = (k * Math.PI) / 8;
        b.state.headingRad = heading;
        // Place the attacker at a known waterline gap for each bearing.
        let lo = 0,
          hi = 44;
        for (let i = 0; i < 22; i++) {
          const d = (lo + hi) / 2;
          b.state.pos = { x: d * Math.sin(bearing), z: d * Math.cos(bearing) };
          if (hullSeparation(a, b).penetration > -gap) lo = d;
          else hi = d;
        }
        const pose = Matrix.RotationYawPitchRoll(heading, 0.06, 0.11);
        pose.setTranslationFromFloats(b.state.pos.x, 0.32, b.state.pos.z);
        for (const p of from) {
          Vector3.TransformCoordinatesToRef(p.local, pose, p.point);
          Vector3.TransformNormalToRef(p.out, pose, p.normal);
        }
        const spans: Span[] = [];
        const inv = pose.clone().invert();
        for (let i = 0; i < 3; i++) {
          const pair = chooseSpan(from, to, spans);
          if (!pair) throw Error(JSON.stringify({ heading, bearing, gap, i }));
          for (const other of spans) {
            if (pair.start === other.start || pair.end === other.end) throw Error('Repeated attachment');
          }
          spans.push(pair);
          // Sample near each rail and midspan in each rolled hull’s own frame.
          const gapM = Math.hypot(pair.end.point.x - pair.start.point.x, pair.end.point.z - pair.start.point.z);
          if (gapM > 16) throw Error('Overlong span');
          for (const t of [0.1, 0.5, 0.9]) {
            const pos = Vector3.Lerp(pair.start.point, pair.end.point, t);
            pos.y -= 4 * t * (1 - t) * Math.min(0.75, 0.12 * gapM);
            for (const [stations, pt] of [
              [from, Vector3.TransformCoordinates(pos, inv)],
              [to, pos],
            ] as const) {
              const depth = Math.min(...stations.map((p) => Vector3.Dot(p.local.subtract(pt), p.out)));
              maxDepth = Math.max(depth, maxDepth);
            }
          }
        }
      }
  expect(maxDepth).toBeLessThan(0.001);
});

function caught(age: number) {
  return { id: 4, elapsed: 20 + age, rush: { stage: 'latched', until: 20 + patrol.rush.latchSec } } as Encounter;
}

it('throws, hauls and parts the lines on encounter time, without crossing the player crew', () => {
  const engine = new NullEngine(),
    scene = new Scene(engine);
  const vessel = (h: Pick<typeof trader, 'id' | 'lengthM' | 'beamM'>) => ({
    spec: { ...h, anchors: {}, buoyancyPoints: [] },
    root: new TransformNode(h.id, scene),
  });
  const pirate = vessel(trader),
    player = vessel(fleet['hero-merchant']);
  pirate.root.position.set(13, 0, 0);
  const view = createRushView(pirate);
  const mesh = scene.meshes[0]!;
  const point = (ring: number) => {
    const data = mesh.getVerticesData('position')!;
    return Vector3.FromArray(data, ring * 24)
      .add(Vector3.FromArray(data, ring * 24 + 12))
      .scale(0.5);
  };
  const free = { ...caught(3), rush: undefined, rushEndedAt: 23 };
  try {
    view.update(player, caught(0.12), false);
    expect(mesh.subMeshes[0]!.indexCount).toBe((mesh.getTotalIndices() * 2) / 3);
    const thrown = point(20);
    view.update(player, caught(0.36), false);
    const slack = point(10).y;
    const party = view.update(player, caught(3), false);
    expect(party).toEqual({ age: 2.6, beam: 8, side: 1, defenders: true });
    expect(mesh.subMeshes[0]!.indexCount).toBe(mesh.getTotalIndices());
    expect(point(10).y).toBeGreaterThan(slack);
    expect(point(10).y).toBeLessThan((point(0).y + point(20).y) / 2);
    expect(thrown.y).toBeGreaterThan(point(20).y);
    expect(thrown.x).toBeGreaterThan(point(20).x);
    const start = point(0),
      end = point(20);
    view.update(player, caught(0), true);
    expect(point(20)).toEqual(end);
    pirate.root.position.y += 0.7;
    view.update(player, caught(3), true);
    expect(point(0).y).toBeCloseTo(start.y + 0.7);
    expect(point(20)).toEqual(end);
    expect(view.update(player, { ...free, elapsed: 23.2 }, false)).toBeUndefined();
    expect(point(20).x).toBeGreaterThan(end.x);
    view.update(player, { ...free, elapsed: 23.5 }, false);
    expect(mesh.isEnabled()).toBe(false);
    view.update(player, caught(0), true);
    expect(mesh.isEnabled()).toBe(true);
    view.update(player, { ...free, boardAt: 31 }, false);
    expect(mesh.isEnabled()).toBe(false);
    view.update(player, caught(3), false);
    view.update(player, free, true);
    expect(mesh.isEnabled()).toBe(false);
    const camera = new ArcRotateCamera('zoom', 0, 1.2, 38, Vector3.Zero(), scene);
    const diameter = (radius: number) => {
      camera.radius = radius;
      camera.getViewMatrix(true);
      view.update(player, caught(3), true);
      const data = mesh.getVerticesData('position')!;
      return Vector3.Distance(Vector3.FromArray(data, 240), Vector3.FromArray(data, 252));
    };
    expect(diameter(38)).toBeCloseTo(0.152);
    expect(diameter(150)).toBeGreaterThan(0.4);
    expect(diameter(650)).toBeLessThan(1);
    view.update(player, null, false);
    expect(mesh.isEnabled()).toBe(false);
    view.dispose();
    expect(scene.meshes).toHaveLength(0);
    expect(scene.materials.some((m) => m.name === 'honey hemp')).toBe(false);
  } finally {
    engine.dispose();
  }
});
