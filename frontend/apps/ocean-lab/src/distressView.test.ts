import { VertexBuffer } from '@babylonjs/core/Buffers/buffer';
import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import { Scene } from '@babylonjs/core/scene';
import type { FrameContext, WaveSampler } from '@aos/contracts';
import { afterEach, expect, it, vi } from 'vitest';
import { Paint } from './distressBoat';
import * as figures from './distressFigure';
import { paintSurvivor } from './distressFigure';
import { createDistressView } from './distressView';

const brig = { lengthM: 30, beamM: 8 };
const ship = { pos: { x: 0, z: 0 }, headingRad: 0 };
const site = { x: -14, z: 9 };
const engines: NullEngine[] = [];
afterEach(() => {
  vi.restoreAllMocks();
  for (const engine of engines.splice(0)) engine.dispose();
});

function fixture(heightAt = (x: number, z: number, t: number) => 0.05 * x - 0.09 * z + 0.1 * t, restoredSide?: -1 | 1) {
  const engine = new NullEngine();
  engines.push(engine);
  const scene = new Scene(engine);
  const sea: WaveSampler = {
    heightAt: vi.fn(heightAt),
    sample: vi.fn((x: number, z: number, t: number) => ({ height: heightAt(x, z, t), normal: { x: 0, y: 1, z: 0 } })),
  };
  const ctx = {
    timeSec: 1.75,
    dtSec: 0.03,
    camera: { globalPosition: new Vector3(1, 8, 2) },
    lampLevel: 0,
    wind: { fromRad: 1.45, speedMs: 6 },
  } as FrameContext;
  const distress = createDistressView(scene, sea, restoredSide);
  const player = new TransformNode('player', scene);
  const view = {
    update(
      ctx: FrameContext,
      mark: typeof site | null,
      motion: typeof ship,
      size: typeof brig,
      progress: number,
      age?: number,
    ) {
      player.position.set(motion.pos.x, player.position.y, motion.pos.z);
      player.rotation.y = motion.headingRad;
      distress.update(ctx, mark, motion, size, progress, player, age);
    },
    get target() {
      return distress.target;
    },
    dispose() {
      distress.dispose();
      player.dispose();
    },
  };
  const mesh = (name: string) => scene.getMeshByName(name)!;
  const boat = () => scene.getTransformNodeByName('rescue boat')!;
  return { scene, view, ctx, mesh, boat, sea, player, distress };
}

it('prepares only waiting figures on approach and reuses the poses across handoff and scenes', () => {
  const paint = vi.spyOn(figures, 'paintSurvivor');
  const { view, ctx, scene, mesh } = fixture();
  view.update(ctx, { x: 849, z: 0 }, ship, brig, 0);
  expect(paint).not.toHaveBeenCalled();
  expect(scene.meshes).toHaveLength(4);
  for (const x of [255, 250, 245]) {
    const calls = paint.mock.calls.length;
    view.update(ctx, { x, z: 0 }, ship, brig, 0);
    expect(paint.mock.calls.length - calls).toBeLessThanOrEqual(1);
    expect(mesh('survivor 0')).toBeNull();
  }
  view.update(ctx, site, ship, brig, 0);
  expect(paint.mock.calls.every(([, pose]) => pose === 'waiting')).toBe(true);
  const person = mesh('survivor 0');
  const rest = Float32Array.from(person.getVerticesData(VertexBuffer.PositionKind)!);
  for (let i = 1; i <= 10; i++) view.update(ctx, site, ship, brig, i / 100);
  paint.mockClear();
  view.update(ctx, site, ship, brig, 0.6);
  ctx.camera.globalPosition.y = 240;
  view.update(ctx, site, ship, brig, 0.6);
  expect(person.isEnabled()).toBe(false);
  expect(mesh('boarding ladder').isEnabled()).toBe(false);
  ctx.camera.globalPosition.y = 8;
  view.update(ctx, site, ship, brig, 0.6);
  expect(mesh('survivor 0')).toBe(person);
  const next = fixture();
  next.view.update(next.ctx, site, ship, brig, 0);
  const other = next.mesh('survivor 0');
  expect(other.material).not.toBe(person.material);
  for (const kind of [VertexBuffer.PositionKind, VertexBuffer.NormalKind, VertexBuffer.ColorKind])
    expect(other.getVerticesData(kind)).not.toBe(person.getVerticesData(kind));
  expect(other.getIndices()).not.toBe(person.getIndices());
  expect(other.getVerticesData(VertexBuffer.PositionKind)).toEqual(rest);
  view.update(ctx, null, ship, brig, 0, 0);
  view.dispose();
  expect(scene.geometries).toHaveLength(0);
  expect(other.isDisposed()).toBe(false);
  next.view.update(next.ctx, site, ship, brig, 0.86);
  next.view.update(next.ctx, null, ship, brig, 0, 0);
  expect(paint).not.toHaveBeenCalled();
});

it('encloses every basis pose in the fixed bounds and keeps blended normals close to the moving surface', () => {
  const { view, ctx, mesh } = fixture();
  view.update(ctx, site, ship, brig, 0);
  for (let i = 0; i < 3; i++) {
    const person = mesh('survivor ' + i);
    const parts = i === 2 ? [person, mesh('waving arm')] : [person];
    for (const pose of ['waiting', 'standing', -1, 1] as const) {
      const arm = new Paint();
      const body = paintSurvivor(i, pose, arm);
      for (const part of parts) {
        const { minimum, maximum } = part.getBoundingInfo();
        const xyz = part === person ? body.xyz : arm.xyz;
        const low = minimum.asArray(),
          high = maximum.asArray();
        expect(xyz.every((v, j) => v >= low[j % 3]! && v <= high[j % 3]!)).toBe(true);
      }
    }
    for (const step of [0.15, 0.25, 0.48, 0.75]) {
      view.update(ctx, site, ship, brig, 0.515 + 0.13 * i + 0.18 * step);
      for (const part of parts) {
        const normals = part.getVerticesData(VertexBuffer.NormalKind)!;
        const exact = new Float32Array(normals.length);
        VertexData.ComputeNormals(part.getVerticesData(VertexBuffer.PositionKind)!, part.getIndices()!, exact);
        let minDot = 1;
        for (let j = 0; j < normals.length; j += 3) {
          const n = Vector3.FromArray(normals, j).normalize();
          minDot = Math.min(minDot, Vector3.Dot(n, Vector3.FromArray(exact, j)));
        }
        expect(minDot).toBeGreaterThan(Math.cos((2 * Math.PI) / 180));
      }
    }
  }
});

it('defers a distant deck reload while remembering the receiving rail', () => {
  const { view, ctx, scene, mesh, distress } = fixture(undefined, -1);
  ctx.camera.globalPosition.y = 250;
  view.update(ctx, null, ship, brig, 0, 6);
  expect(scene.meshes).toHaveLength(0);
  expect(distress.receivingSide).toBe(-1);
  ctx.camera.globalPosition.y = 8;
  view.update(ctx, null, ship, brig, 0, 7);
  expect(mesh('rescued passengers').getBoundingInfo().boundingBox.center.x).toBeLessThan(0);
});

it('builds a metre-scale curved hull, with finite normals and no loose or degenerate geometry', () => {
  const { scene, view, ctx, mesh } = fixture();
  view.update(ctx, site, ship, brig, 0);
  const box = mesh('clinker boat').getBoundingInfo().boundingBox;
  expect(box.maximum.z - box.minimum.z).toBeCloseTo(7, 0);
  expect(box.maximum.x - box.minimum.x).toBeCloseTo(2.28, 1);
  expect(box.maximum.y).toBeGreaterThan(4.5);
  expect(box.minimum.y).toBeLessThan(0);
  expect(mesh('clinker boat').getTotalIndices()).toBeGreaterThan(5 * mesh('distant boat').getTotalIndices());
  for (const m of scene.meshes) {
    expect(m.isPickable).toBe(false);
    const data = m.getVerticesData(VertexBuffer.PositionKind)!;
    const normals = m.getVerticesData(VertexBuffer.NormalKind)!;
    const colours = m.getVerticesData(VertexBuffer.ColorKind)!;
    const indices = m.getIndices()!;
    expect(new Set(indices).size).toBe(data.length / 3);
    expect(colours.length).toBe((data.length / 3) * 4);
    expect([...data, ...normals, ...colours].every(Number.isFinite)).toBe(true);
    let minArea = Infinity;
    for (let i = 0; i < indices.length; i += 3) {
      const a = Vector3.FromArray(data, indices[i]! * 3);
      const b = Vector3.FromArray(data, indices[i + 1]! * 3);
      const c = Vector3.FromArray(data, indices[i + 2]! * 3);
      minArea = Math.min(minArea, Vector3.Cross(a.subtract(b), a.subtract(c)).length());
    }
    expect(minArea, m.name).toBeGreaterThan(1e-8);
  }
});

it('fits the visible waterplane in world space with the correct roll and pitch signs', () => {
  const { view, ctx, boat, sea } = fixture();
  view.update(ctx, site, ship, brig, 0);
  const root = boat();
  expect(sea.heightAt).toHaveBeenCalledTimes(5);
  expect(sea.sample).toHaveBeenCalledTimes(3);
  expect(root.position.y).toBeCloseTo(0.05 * site.x - 0.09 * site.z + 0.1 * ctx.timeSec);
  const matrix = root.computeWorldMatrix(true);
  for (const point of [new Vector3(1, 0, 0), new Vector3(0, 0, 3)]) {
    const p = Vector3.TransformCoordinates(point, matrix);
    expect(p.y).toBeCloseTo(0.05 * p.x - 0.09 * p.z + 0.1 * ctx.timeSec, 2);
  }
});

it.each([brig, { lengthM: 27, beamM: 7.1 }, { lengthM: 16, beamM: 4.7 }])(
  'keeps the actual hull outside the $lengthM m player ship through the whole recovery',
  (size) => {
    const { view, ctx, boat, mesh } = fixture((x, z) => 2 * Math.sin(x * 0.86 + z * 0.92));
    for (const headingRad of [0, 1.08, 3.8, 5.1])
      for (const side of [-1, 1]) {
        const motion = { ...ship, headingRad };
        const s = Math.sin(headingRad),
          c = Math.cos(headingRad);
        const mark = { x: side * c * 0.25, z: -side * s * 0.25 };
        view.update(ctx, null, motion, size, 0);
        for (let step = 0; step <= 20; step++) {
          const progress = step / 20;
          view.update(ctx, mark, motion, size, progress);
          const root = boat();
          expect(Math.abs(root.rotation.x)).toBeLessThanOrEqual(0.32);
          expect(Math.abs(root.rotation.z)).toBeLessThanOrEqual(0.41);
          const matrix = root.computeWorldMatrix(true);
          const xyz = mesh('clinker boat').getVerticesData(VertexBuffer.PositionKind)!;
          let outside = Infinity;
          for (let i = 0; i < xyz.length; i += 3) {
            const p = Vector3.TransformCoordinates(Vector3.FromArray(xyz, i), matrix);
            outside = Math.min(outside, side * (p.x * c - p.z * s));
          }
          expect(outside).toBeGreaterThan(size.beamM / 2);
          if (step === 20) {
            const p = root.position;
            expect(side * (p.x * c - p.z * s) - size.beamM / 2).toBeCloseTo(1.94);
            expect(Math.cos(root.rotation.y - headingRad)).toBeCloseTo(1);
          }
        }
      }
  },
);

it('keeps the receiving side through a crossing and sends the waving sailor up last', () => {
  const { scene, view, ctx, mesh, boat } = fixture();
  const waiting = () =>
    scene.meshes.filter((m) => m.name.startsWith('survivor') && m.isEnabled() && m.position.x < 2).length;
  view.update(ctx, { x: -0.1, z: 8 }, ship, brig, 0);
  expect(waiting()).toBe(3);
  for (const [progress, count] of [
    [0.7, 2],
    [0.83, 1],
    [0.97, 0],
  ] as const) {
    view.update(ctx, { x: 0.2, z: 5 }, ship, brig, progress);
    expect(waiting()).toBe(count);
    expect(mesh('waving arm').isEnabled()).toBe(true);
    for (let i = 0; i < 3; i++) expect(mesh('survivor ' + i).isEnabled()).toBe(true);
    expect(boat().position.x).toBeLessThan(0);
    expect(mesh('clinker boat').isEnabled()).toBe(true);
  }
});

it('holds the cloth, idle yaw and wave gesture still under reduced motion while following the sea and dusk', () => {
  const { view, ctx, boat, mesh } = fixture();
  const still = { ...ctx, reducedMotion: true };
  view.update(still, site, ship, brig, 0);
  const cloth = () => Array.from(mesh('quartering').getVerticesData(VertexBuffer.PositionKind)!);
  const start = cloth(),
    yaw = boat().rotation.y,
    wave = mesh('waving arm').rotation.z,
    level = boat().position.y;
  expect(mesh('rescue lantern glow').isEnabled()).toBe(false);
  view.update({ ...still, timeSec: 4, lampLevel: 0.85 }, site, ship, brig, 0);
  expect(mesh('rescue lantern glow').isEnabled()).toBe(true);
  expect(mesh('rescue lantern glow').position.equalsWithEpsilon(mesh('lantern glass').getAbsolutePosition())).toBe(
    true,
  );
  expect(cloth()).toEqual(start);
  expect(boat().rotation.y).toBe(yaw);
  expect(mesh('waving arm').rotation.z).toBe(wave);
  expect(boat().position.y).toBeGreaterThan(level);
  view.update(ctx, site, ship, brig, 0);
  expect(cloth()).not.toEqual(start);
  expect(mesh('waving arm').rotation.z).not.toBe(wave);
});

it('skips absent or out-of-range sites, drops close detail and releases all owned objects', () => {
  const { view, ctx, scene, sea } = fixture();
  const materials = scene.materials.length;
  view.update(ctx, null, ship, brig, 0);
  view.update(ctx, { x: 1000, z: 0 }, ship, brig, 0);
  expect(scene.meshes).toHaveLength(0);
  view.update(ctx, { x: 370, z: 0 }, ship, brig, 0);
  expect(sea.heightAt).toHaveBeenCalledTimes(1);
  expect(sea.sample).not.toHaveBeenCalled();
  expect(
    scene.meshes
      .filter((m) => m.isEnabled())
      .map((m) => m.name)
      .sort(),
  ).toEqual(['distant boat', 'lantern glass', 'quartering']);
  view.update({ ...ctx, lampLevel: 1 }, site, ship, brig, 0);
  view.update(ctx, null, ship, brig, 0);
  expect(scene.meshes.some((m) => m.isEnabled())).toBe(false);
  view.dispose();
  expect(scene.meshes).toHaveLength(0);
  expect(scene.transformNodes).toHaveLength(0);
  expect(scene.materials).toHaveLength(materials);
});

it('continues the same turn if the receiving ship crosses the opposite bearing during the haul', () => {
  const { view, ctx, boat } = fixture();
  const still = { ...ctx, reducedMotion: true };
  const opposite = 0.63 + Math.PI;
  view.update(still, site, { ...ship, headingRad: opposite - 0.01 }, brig, 0.27);
  const yaw = boat().rotation.y;
  view.update(still, site, { ...ship, headingRad: opposite + 0.01 }, brig, 0.28);
  expect(Math.abs(boat().rotation.y - yaw)).toBeLessThan(0.13);
});

it.each([-1, 1])('casts a weighted arc then draws tight between the moving rails on side %i', (side) => {
  const { view, ctx, boat, mesh, player, scene } = fixture();
  const mark = { x: 14 * side, z: 8 };
  view.update(ctx, mark, ship, brig, 0);
  const rope = mesh('rescue line');
  const count = scene.meshes.length;
  const ring = (j: number) => {
    const xyz = rope.getVerticesData(VertexBuffer.PositionKind)!;
    const point = Vector3.Zero();
    for (let i = 0; i < 6; i++) point.addInPlace(Vector3.FromArray(xyz, (6 * j + i) * 3));
    return point.scaleInPlace(1 / 6);
  };
  const tension = () => (ring(0).y + ring(20).y) / 2 - ring(10).y;
  const rail = () => Vector3.TransformCoordinates(new Vector3(side * 3.704, 3.27, 3.75), player.getWorldMatrix());
  const bow = () => Vector3.TransformCoordinates(new Vector3(-side * 0.66, 0.9, 2.2), boat().getWorldMatrix());
  expect(rope.isEnabled()).toBe(false);
  view.update(ctx, mark, ship, brig, 0.0625);
  expect(rope.isEnabled()).toBe(true);
  expect(ring(20).y).toBeGreaterThan(rail().y);
  expect(ring(20).x).toBeCloseTo((rail().x + bow().x) / 2);
  view.update(ctx, mark, ship, brig, 0.125);
  expect(Vector3.Distance(ring(20), bow())).toBeLessThan(0.001);
  expect(tension()).toBeGreaterThan(0.65);
  player.rotation.z = side * 0.2;
  player.position.y = 1.2;
  view.update({ ...ctx, timeSec: 6 }, mark, { pos: { x: 1, z: 2 }, headingRad: 0.16 }, brig, 0.72);
  expect(Vector3.Distance(ring(0), rail())).toBeLessThan(0.001);
  expect(Vector3.Distance(ring(20), bow())).toBeLessThan(0.001);
  expect(tension()).toBeLessThan(0.22);
  expect(scene.meshes.filter((m) => m.name !== 'boarding ladder')).toHaveLength(count);
});

it('slackens and retrieves the line, leaves the empty boat afloat while the ship moves off and fades the scene', () => {
  const { view, ctx, boat, mesh, scene, player } = fixture();
  view.update(ctx, site, ship, brig, 0.99);
  const start = boat().position.clone();
  const span = () => {
    const xyz = mesh('rescue line').getVerticesData(VertexBuffer.PositionKind)!;
    return Vector3.Distance(Vector3.FromArray(xyz), Vector3.FromArray(xyz, xyz.length - 18));
  };
  const fast = span();
  view.update(ctx, null, ship, brig, 0, 0);
  expect(Vector3.Distance(boat().position, start)).toBeLessThan(0.01);
  view.update(ctx, null, ship, brig, 0, 0.55);
  expect(span()).toBeLessThan(fast * 0.55);
  const leaving = { pos: { x: 0, z: 13 }, headingRad: 0 };
  player.rotation.x = 0.15;
  player.rotation.z = -0.17;
  view.update({ ...ctx, timeSec: 5 }, null, leaving, brig, 0, 3);
  expect(mesh('rescue line').isEnabled()).toBe(false);
  expect(view.target?.x).toBeLessThan(start.x - 1);
  expect(view.target?.z).toBeLessThan(start.z);
  expect(boat().position.y).toBeCloseTo(0.05 * boat().position.x - 0.09 * boat().position.z + 0.5 + 0.065);
  const group = mesh('rescued passengers');
  expect(group.parent).toBe(player);
  expect(group.computeWorldMatrix(true).equalsWithEpsilon(player.getWorldMatrix())).toBe(true);
  view.update(ctx, null, leaving, brig, 0, 4.25);
  expect(mesh('clinker boat').material!.alpha).toBeCloseTo(0.5);
  expect(group.material!.alpha).toBe(1);
  view.update(ctx, null, leaving, brig, 0, 5);
  expect(view.target).toBeNull();
  expect(scene.meshes.map((m) => m.name)).toEqual(['rescued passengers']);
  expect(group.isEnabled()).toBe(true);
  view.update(ctx, site, ship, brig, 0);
  expect(group.isDisposed()).toBe(true);
  expect(mesh('clinker boat').material!.alpha).toBe(1);
});

it('eases back on a slipped line and accepts a retry without replaying success', () => {
  const { view, ctx, boat, mesh } = fixture();
  view.update(ctx, site, ship, brig, 0.76);
  const held = boat().position.clone();
  view.update(ctx, site, ship, brig, 0);
  expect(mesh('rescue line').isEnabled()).toBe(false);
  expect(boat().position.equalsWithEpsilon(held)).toBe(true);
  view.update({ ...ctx, timeSec: ctx.timeSec + 1 }, site, ship, brig, 0.01);
  expect(mesh('rescue line').isEnabled()).toBe(true);
  expect(boat().position.x).toBeLessThan(held.x);
  expect(boat().position.x).toBeGreaterThan(site.x);
  const retry = boat().position.clone();
  view.update({ ...ctx, timeSec: ctx.timeSec + 1 }, site, ship, brig, 0);
  expect(boat().position.equalsWithEpsilon(retry)).toBe(true);
  view.update({ ...ctx, timeSec: ctx.timeSec + 4 }, site, ship, brig, 0);
  expect(boat().position.x).toBeCloseTo(site.x);
  expect(mesh('survivor 0').position.x).toBeCloseTo(-0.24);
  view.update(ctx, null, ship, brig, 0);
  expect(view.target).toBeNull();
});

it('keeps the line fast without a throw, climb or cast-off animation in reduced motion', () => {
  const { view, ctx, mesh, boat } = fixture();
  const still = { ...ctx, reducedMotion: true };
  view.update(still, site, ship, brig, 0.01);
  const line = () => Array.from(mesh('rescue line').getVerticesData(VertexBuffer.PositionKind)!);
  const thrown = line();
  view.update(still, site, ship, brig, 0.1);
  expect(line()).toEqual(thrown);
  view.update(still, site, ship, brig, 0.65);
  expect(mesh('survivor 0').position.x).toBeCloseTo(-0.24);
  view.update(still, site, ship, brig, 0.75);
  expect(mesh('survivor 0').position.x).toBeGreaterThan(2);
  expect(mesh('boarding ladder')).toBeNull();
  const x = boat().position.x;
  view.update(still, null, ship, brig, 0, 2);
  expect(mesh('rescue line').isEnabled()).toBe(false);
  expect(boat().position.x).toBeCloseTo(x);
});

it('rounds either end without jumping at cast, contact or release from maximum range', () => {
  const { view, ctx, boat } = fixture(() => 0);
  for (const z of [-35, 35]) {
    const mark = { x: 0, z };
    view.update(ctx, null, ship, brig, 0);
    view.update(ctx, mark, ship, brig, 0);
    const last = boat().position.clone();
    for (let i = 1; i < 100; i++) {
      const t = i / 10;
      view.update(
        { ...ctx, timeSec: t },
        t < 8 ? mark : null,
        ship,
        brig,
        t < 8 ? t / 8 : 0,
        t < 8 ? undefined : t - 8,
      );
      const point = boat().position;
      expect(Vector3.Distance(point, last)).toBeLessThan(1.7);
      if (Math.abs(point.z) < 19) expect(point.x).toBeGreaterThan(5.9);
      if (t >= 4.6 && t <= 8) expect(point.z).toBeCloseTo(-2.7);
      last.copyFrom(point);
    }
  }
});

it.each([-1, 1])('plants boots on the same ladder and reaches the ropes on side %i as the ship rolls', (side) => {
  const { view, ctx, mesh, player } = fixture();
  const mark = { x: 10 * side, z: 0 };
  for (const size of [brig, { lengthM: 27, beamM: 7.1 }, { lengthM: 16, beamM: 4.7 }]) {
    view.update(ctx, null, ship, size, 0);
    for (let i = 0; i < 3; i++) {
      player.rotation.x = i * 0.06;
      player.rotation.z = side * (0.18 - i * 0.15);
      player.position.y = i * 0.12;
      view.update(ctx, mark, ship, size, 0.59 + i * 0.13);
      const ladder = mesh('boarding ladder');
      expect(ladder.parent).toBe(player);
      expect(ladder.isEnabled()).toBe(true);
      expect(side * ladder.position.x).toBeGreaterThan(size.beamM / 2);
      const inLadder = ladder.computeWorldMatrix(true).clone().invert();
      const parts = [mesh('survivor ' + i)];
      if (i === 2) parts.push(mesh('waving arm'));
      const points = parts.flatMap((part) => {
        const xyz = part.getVerticesData(VertexBuffer.PositionKind)!;
        const matrix = part.computeWorldMatrix(true).multiply(inLadder);
        return Array.from({ length: xyz.length / 3 }, (_, j) =>
          Vector3.TransformCoordinates(Vector3.FromArray(xyz, j * 3), matrix),
        );
      });
      const xyz = ladder.getVerticesData(VertexBuffer.PositionKind)!;
      const rungs = new Set<number>();
      for (let j = 0; j < xyz.length; j += 3) {
        if (Math.abs(xyz[j + 2]!) > 0.4 && xyz[j]! > 0) rungs.add(xyz[j + 1]!);
      }
      const low = Math.min(...points.map((p) => p.y));
      const toes = points.filter((p) => Math.abs(p.x) < 0.11 && p.y < low + 0.36 && Math.abs(p.z) < 0.24);
      expect(Array.from(rungs).some((y) => toes.some((p) => Math.abs(p.y - y) < 0.01))).toBe(true);
      for (const z of [-0.3, 0.3]) {
        expect(points.some((p) => Math.hypot(p.x, p.z - z) < 0.065 && p.y > low + 0.9)).toBe(true);
      }
    }
  }
});

it.each([-1, 1])('keeps all three figures in place across handoff on side %i', (side) => {
  const { view, ctx, mesh, player } = fixture();
  player.rotation.z = side * 0.16;
  player.rotation.x = -0.07;
  view.update(ctx, { x: 14 * side, z: 9 }, ship, brig, 0.999);
  const inverse = player.getWorldMatrix().clone().invert();
  const before = [0, 1, 2].map((i) => {
    const person = mesh('survivor ' + i);
    const origin = Vector3.FromArray(person.getVerticesData(VertexBuffer.PositionKind)!);
    return Vector3.TransformCoordinates(origin, person.computeWorldMatrix(true).multiply(inverse));
  });
  view.update(ctx, null, ship, brig, 0, 0);
  const group = mesh('rescued passengers');
  const xyz = group.getVerticesData(VertexBuffer.PositionKind)!;
  for (const point of before) {
    expect(side * point.x).toBeGreaterThan(2.5);
    expect(side * point.x).toBeLessThan(brig.beamM / 2);
    expect(point.y).toBeGreaterThan(2.6);
    expect(
      Array.from({ length: xyz.length / 3 }, (_, j) => Vector3.FromArray(xyz, j * 3)).some((p) =>
        p.equalsWithEpsilon(point, 0.001),
      ),
    ).toBe(true);
  }
  expect(mesh('boarding ladder').isEnabled()).toBe(false);
  expect(mesh('survivor 0').isEnabled()).toBe(false);
});

it.each([-1, 1])('restores rail %i after crossing the bow, during transfer and again after cast-off', (side) => {
  const start = fixture();
  const mark = { x: -side * 0.2, z: 5 };
  start.view.update(start.ctx, { x: side * 0.1, z: 8 }, ship, brig, 0);
  start.view.update(start.ctx, mark, ship, brig, 0.6);
  const transfer = fixture(undefined, start.distress.receivingSide);
  expect(transfer.distress.receivingSide).toBe(side);
  transfer.view.update(transfer.ctx, mark, ship, brig, 0.7);
  expect(side * transfer.mesh('boarding ladder').position.x).toBeGreaterThan(brig.beamM / 2);
  transfer.view.update(transfer.ctx, null, ship, brig, 0, 0);
  transfer.view.update(transfer.ctx, null, ship, brig, 0, 6);
  expect(transfer.view.target).toBeNull();
  expect(transfer.distress.receivingSide).toBe(side);

  const aboard = fixture(undefined, transfer.distress.receivingSide);
  aboard.view.update(aboard.ctx, null, ship, brig, 0, 6);
  expect(aboard.view.target).toBeNull();
  expect(side * aboard.mesh('rescued passengers').getBoundingInfo().boundingBox.center.x).toBeGreaterThan(2.5);
  expect(aboard.distress.receivingSide).toBe(side);
  aboard.view.update(aboard.ctx, null, ship, brig, 0);
  expect(aboard.distress.receivingSide).toBeUndefined();
});

it.each([1, 94])('restores only the deck group from aboard age %i and disposes it on landing', (age) => {
  const { view, ctx, scene, mesh, sea, player } = fixture();
  const materials = scene.materials.length;
  view.update(ctx, null, ship, brig, 0, age);
  expect(view.target).toBeNull();
  const group = mesh('rescued passengers');
  expect(group.parent).toBe(player);
  expect(group.getBoundingInfo().boundingBox.center.x).toBeGreaterThan(0);
  expect(group.isEnabled()).toBe(true);
  const colors = group.getVerticesData(VertexBuffer.ColorKind)!;
  const figures = [0, 1, 2].flatMap((i) => paintSurvivor(i, 'standing').rgba);
  expect(Float32Array.from(colors)).toEqual(Float32Array.from(figures));
  ctx.camera.globalPosition.x = 350;
  view.update(ctx, null, ship, brig, 0, age + 1);
  expect(group.isEnabled()).toBe(false);
  ctx.camera.globalPosition.x = 5;
  view.update({ ...ctx, reducedMotion: true }, null, ship, brig, 0, age + 40);
  expect(group.isEnabled()).toBe(true);
  expect(scene.meshes).toHaveLength(1);
  expect(sea.sample).not.toHaveBeenCalled();
  expect(sea.heightAt).not.toHaveBeenCalled();
  view.update(ctx, null, ship, brig, 0);
  expect(scene.meshes).toHaveLength(0);
  expect(scene.materials).toHaveLength(materials);
});
