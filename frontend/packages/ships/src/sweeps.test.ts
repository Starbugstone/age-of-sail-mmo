import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import type { AbstractMesh } from '@babylonjs/core/Meshes/abstractMesh';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import { Scene } from '@babylonjs/core/scene';
import { expect, it } from 'vitest';
import brig from './specs/hero-merchant.json';
import coaster from './specs/lateen-coaster.json';
import trader from './specs/three-mast-trader.json';
import voyage from '@shared/data/sailing/voyage.json';
import { STOWED_SWEEPS } from '@aos/contracts';
import { createSweeps, sweepWatch } from './sweeps';
import { BladeTrail } from './sweepWash';

const flatWater = {
  heightAt: () => 0,
  sample: () => ({ height: 0, normal: { x: 0, y: 1, z: 0 } }),
};

/** Centre of the eight vertices on the end of each placed sweep. */
function bladeTip(mesh: AbstractMesh, index: number): Vector3 {
  const vertices = mesh.getVerticesData('position')!;
  const tip = Vector3.Zero();
  for (let k = 128; k < 136; k++) tip.addInPlace(Vector3.FromArray(vertices, 3 * (136 * index + k)));
  return tip.scale(1 / 8);
}

it.each([brig, coaster, trader])('$id puts an existing hand at every sweep on both beams', (spec) => {
  const watch = sweepWatch(spec.crewStations);
  expect(watch.size).toBe(spec.id === 'lateen-coaster' ? 2 : 4);
  for (const [hand, seat] of watch) {
    expect(spec.crewStations).toContain(hand);
    expect([...watch.values()]).toContainEqual({ ...seat, x: -seat.x, slopeX: -seat.slopeX });
  }
});

it('dips and lifts opposite blades together on a heeled and pitched hull over sloping water', () => {
  const engine = new NullEngine();
  const scene = new Scene(engine);
  const root = new TransformNode('brig', scene);
  root.position.set(125, 0.6, 43);
  root.rotation.set(0.06, 1.4, -0.1);
  const heightAt = (x: number, z: number) => 0.04 * (x - 125) - 0.02 * (z - 43);
  const watch = sweepWatch(brig.crewStations);
  const sweeps = createSweeps(root, brig.beamM, watch, {
    heightAt,
    sample(x, z) {
      return { height: heightAt(x, z), normal: { x: -0.04, y: 1, z: 0.02 } };
    },
  });
  try {
    const mesh = scene.getMeshByName('Working sweeps')!;
    if (!(mesh instanceof Mesh)) throw Error('Missing sweep mesh');
    for (const [calm, rate, dip] of [
      [false, 2.65, 0.47],
      [true, 1.25, 0.3],
    ] as const) {
      for (const phase of [Math.PI / 2, 1.5 * Math.PI]) {
        sweeps.update({ phase: 'rowing', deployment: 1 }, phase / rate, calm);
        for (let i = 0; i < watch.size; ++i) {
          const blade = Vector3.TransformCoordinates(bladeTip(mesh, i), root.getWorldMatrix());
          expect(Math.abs(blade.y - heightAt(blade.x, blade.z) + dip * Math.sin(phase))).toBeLessThan(0.03);
        }
      }
    }
    sweeps.update(STOWED_SWEEPS, 0, false);
    expect(mesh.isEnabled()).toBe(true);
  } finally {
    sweeps.dispose();
    scene.dispose();
    engine.dispose();
  }
});

it('reverses on the same timber pose, staggers the first catches and settles the pair into time', () => {
  const engine = new NullEngine(),
    scene = new Scene(engine);
  const watch = sweepWatch(brig.crewStations);
  const sweeps = createSweeps(new TransformNode('brig', scene), brig.beamM, watch, flatWater);
  const mesh = scene.getMeshByName('Working sweeps')!;
  try {
    sweeps.update(STOWED_SWEEPS, 0, false);
    const color = mesh.getVerticesData('color')!;
    expect(color[0]).toBeGreaterThan(color[2]!); // retain the ash grain in the combined batch
    sweeps.update({ phase: 'running-out', deployment: 0.5 }, 2.5, false);
    const midway = bladeTip(mesh, 0);
    sweeps.update({ phase: 'shipping', deployment: 0.5 }, 2.5, false);
    expect(bladeTip(mesh, 0)).toEqual(midway);
    const catchTime = voyage.runOutSec * voyage.firstSweepCatch;
    for (let frame = 0; frame <= 151; frame++) {
      const t = frame / 30;
      const deployment = Math.min(1, t / voyage.runOutSec);
      sweeps.update({ phase: deployment < 1 ? 'running-out' : 'rowing', deployment }, t, false);
      if (Math.abs(t - catchTime) < 1e-8) {
        expect(bladeTip(mesh, 0).y).toBeCloseTo(0, 3);
        expect(bladeTip(mesh, 3).y).toBeGreaterThan(0.1);
      }
    }
    expect(Math.abs(bladeTip(mesh, 0).z - bladeTip(mesh, 1).z)).toBeGreaterThan(0.1);
    sweeps.update({ phase: 'rowing', deployment: 1 }, 12, false);
    expect(bladeTip(mesh, 0).z).toBeCloseTo(bladeTip(mesh, 1).z, 4);
  } finally {
    sweeps.dispose();
    scene.dispose();
    engine.dispose();
  }
});

// The sheer and frame half-breadths used by the Blender loft in assets/blender/ships/hull.py.
const frames = [
  [-1, 3.1],
  [-0.92, 3.49],
  [-0.76, 3.77],
  [-0.52, 3.96],
  [-0.25, 4],
  [0, 3.98],
  [0.25, 3.85],
  [0.48, 3.54],
  [0.65, 3],
  [0.79, 2.24],
  [0.89, 1.36],
  [0.96, 0.65],
  [1, 0.12],
] as const;

it.each([brig, coaster, trader])(
  '$id keeps the feathered blades inside the parked rail and clear of the loft in transit',
  (spec) => {
    const engine = new NullEngine(),
      scene = new Scene(engine);
    const root = new TransformNode(spec.id, scene),
      watch = sweepWatch(spec.crewStations);
    const sweeps = createSweeps(root, spec.beamM, watch, flatWater);
    const mesh = scene.getMeshByName('Working sweeps')!;
    const heightScale = spec.id === 'lateen-coaster' ? 0.6 : spec.id === 'three-mast-trader' ? 0.9 : 1;
    try {
      for (const calm of [false, true]) {
        let last: number[] = [];
        for (let tick = 0; tick <= 300; tick++) {
          const deployment = 1 - Math.abs(tick / 150 - 1);
          sweeps.update({ deployment, phase: tick < 150 ? 'running-out' : 'shipping' }, tick / 30, calm);
          const xyz = mesh.getVerticesData('position')!;
          const wood = Array.from(xyz.slice(0, 3 * 136 * watch.size));
          for (let j = 0; j < wood.length; j += 3) {
            const x = Math.abs(wood[j]!),
              y = wood[j + 1]!,
              z = wood[j + 2]!;
            const fraction = z / (spec.lengthM / 2);
            const f = frames.findIndex(([s]) => s >= fraction);
            if (f < 1) throw Error('Sweep outside hull length');
            const [a, wa] = frames[f - 1]!,
              [b, wb] = frames[f]!;
            const railX = ((wa + ((wb - wa) * (fraction - a)) / (b - a)) * 0.958 * spec.beamM) / 8;
            const railY =
              heightScale * (3.18 + 1.96 * Math.max(0, -fraction) ** 1.4 + 0.89 * Math.max(0, fraction) ** 2);
            // The carved blade begins on ring 8. The narrow shaft rests on the gunwale at work.
            const blade = (j / 3) % 136 >= 64;
            const deck = railY - heightScale * 0.47 + heightScale * 0.12 * (1 - (x / railX) ** 2);
            if (deployment === 0 && x > railX - 0.08) throw Error('Parked sweep overhangs bulwark');
            const obstruction = x < railX - 0.12 ? deck : railY + 0.04;
            if (blade && x <= railX + 0.15 && y < obstruction)
              throw Error(JSON.stringify({ tick, j, x, y, z, obstruction }));
            if (!(x < 1.7 * spec.beamM && Math.abs(y) < 9)) throw Error('Unbounded sweep');
            if (last.length && Math.hypot(wood[j]! - last[j]!, y - last[j + 1]!, z - last[j + 2]!) > 0.65)
              throw Error('Discontinuous sweep');
          }
          last = wood;
        }
      }
    } finally {
      sweeps.dispose();
      scene.dispose();
      engine.dispose();
    }
  },
);

it('keeps the launch position and height at each tenth of a second across frame rates, pauses and teleports', () => {
  function stroke(frames: number) {
    const trail = new BladeTrail();
    for (let i = 0; i <= frames; i++) {
      const t = i / frames;
      trail.trace(t, 12 + t, 2 * t, -5 * t, 1 - t);
    }
    return trail;
  }
  const quick = stroke(120),
    slow = stroke(8);
  const marks = slow.marks.filter((m) => Number.isFinite(m.time));
  expect(marks).toHaveLength(11);
  for (const [i, m] of marks.entries()) {
    expect(m.x).toBeCloseTo(12 + i / 10);
    expect(m.y).toBeCloseTo(quick.marks[i]!.y);
    expect(m.z).toBeCloseTo(-i / 2);
    expect(m.force).toBeCloseTo(quick.marks[i]!.force);
    if (i > 0) {
      expect(m.dx).toBeCloseTo(1 / Math.sqrt(26));
      expect(m.dz).toBeCloseTo(-5 / Math.sqrt(26));
      expect(m.dx).toBeCloseTo(quick.marks[i]!.dx);
      expect(m.dz).toBeCloseTo(quick.marks[i]!.dz);
    }
  }
  const snapshot = structuredClone(slow.marks);
  slow.trace(1, 13, 2, -5, 0);
  expect(slow.marks).toEqual(snapshot);
  slow.trace(1.05, 450, 0, -8, 0);
  expect(slow.marks.filter((m) => Number.isFinite(m.time))).toHaveLength(1);
  slow.trace(0, 7, 0, 9, 1);
  expect(slow.marks.filter((m) => Number.isFinite(m.time))).toEqual([
    { time: 0, x: 7, y: 0, z: 9, force: 1, dx: 0, dz: 1 },
  ]);
});

it('feathers the blades for recovery, scales the spray draw and clears it on a distant or reduced-motion view', () => {
  const engine = new NullEngine(),
    scene = new Scene(engine);
  const sweeps = createSweeps(new TransformNode('brig', scene), brig.beamM, sweepWatch(brig.crewStations), flatWater);
  const mesh = scene.getMeshByName('Working sweeps')!;
  const wash = scene.getMeshByName('Sweep eddies and spray')!;
  const rowing = { phase: 'rowing', deployment: 1 } as const;
  const tipHeight = () => {
    const xyz = mesh.getVerticesData('position')!;
    return Math.abs(xyz[3 * 128 + 1]! - xyz[3 * 132 + 1]!);
  };
  try {
    const drive = Math.PI / 2 / 2.65;
    sweeps.update(rowing, drive, false, true, 'high');
    expect(wash.isEnabled()).toBe(true);
    expect(tipHeight()).toBeGreaterThan(0.31);
    const high = wash.subMeshes[0]!.indexCount;
    sweeps.update(rowing, drive, false, true, 'low');
    expect(wash.subMeshes[0]!.indexCount).toBeLessThan(high);
    sweeps.update(rowing, 3 * drive, false);
    expect(tipHeight()).toBeLessThan(0.1);
    expect(wash.isEnabled()).toBe(false);
    sweeps.update(rowing, drive, false);
    sweeps.update(rowing, drive, false, false);
    expect(wash.isEnabled()).toBe(false);
    sweeps.update(rowing, drive, true);
    expect(wash.isEnabled()).toBe(false);
    sweeps.update(STOWED_SWEEPS, drive, false);
    expect(wash.isEnabled()).toBe(false);
  } finally {
    sweeps.dispose();
    expect(scene.getMeshByName('Sweep eddies and spray')).toBeNull();
    scene.dispose();
    engine.dispose();
  }
});
