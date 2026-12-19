import { FreeCamera } from '@babylonjs/core/Cameras/freeCamera';
import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { Scene } from '@babylonjs/core/scene';
import { createNetView } from './netView';
import brig from './specs/hero-merchant.json';
import coaster from './specs/lateen-coaster.json';
import trader from './specs/three-mast-trader.json';
import { describe, expect, it } from 'vitest';
import type { WaveSampler } from '@aos/contracts';
import { NET_FLOATS, bagRadius, catchFishCount, fishBreach, netDepth, netPose, placeCork } from './nets';

describe('a floating cork line', () => {
  it('samples the rotated world footprint and stays on the sea throughout payout and soaking', () => {
    const height = (x: number, z: number, t: number) => 1.18 * Math.sin(x * 0.41 + t) + 0.87 * Math.cos(z * 0.18 - t);
    const waves: WaveSampler = { sample: (x, z, t) => ({ height: height(x, z, t), normal: { x: 0, y: 1, z: 0 } }) };
    const ship = { x: 1060, z: -220 },
      p = { x: 0, y: 0, z: 0, waterY: 0 };
    for (const heading of [0, 1.3, 3.8])
      for (const side of [-1, 1])
        for (const time of [0, 2, 4, 36, 122]) {
          const pose = netPose({
            kind: 'out',
            id: 1,
            elapsedSec: time,
            readyInSec: 60 - time,
            fullInSec: Math.max(0, 120 - time),
            bout: false,
          });
          for (let i = 0; i < NET_FLOATS; i++) {
            placeCork(
              p,
              i / (NET_FLOATS - 1),
              pose,
              8,
              side,
              { x: side * 3.92, y: 3.71, z: 3 },
              ship,
              heading,
              waves,
              time,
            );
            expect(p.y - height(p.x, p.z, time)).toBeCloseTo(0.075, 9);
            expect(Math.hypot(p.x - ship.x, p.z - ship.z)).toBeLessThan(32);
            expect(side * ((p.x - ship.x) * Math.cos(heading) - (p.z - ship.z) * Math.sin(heading))).toBeGreaterThan(
              3.9,
            );
          }
        }
  });
  it('scales the representative fish school monotonically, including an empty hold receipt', () => {
    const counts = Array.from({ length: 150 }, (_, i) => catchFishCount(i));
    expect(counts[0]).toBe(0);
    expect(counts[12]).toBeLessThan(counts[28]!);
    expect(counts).toEqual([...counts].sort((a, b) => a - b));
    expect(counts.at(-1)).toBe(20);
  });
});

it('pitches into and out of a breach, leaving the splash at the re-entry', () => {
  const leap = (t: number) => fishBreach(t / (0.285 * 3.5), 0);
  expect(leap(0).rise).toBeLessThan(0);
  expect(leap(0.42).rise).toBeCloseTo(0.715);
  expect(leap(0.15).pitch).toBeCloseTo(-leap(0.69).pitch);
  expect(leap(0.15).pitch).toBeLessThan(0);
  expect(leap(0.65).splash).toBe(0);
  expect(leap(0.84).rise).toBeLessThan(0);
  expect(leap(0.84).splash).toBeGreaterThan(0);
  expect(leap(1.33).along).toBe(leap(0.84).along);
  expect(leap(1.34).splash).toBe(1);
});

it('lifts the weighted pocket above the rail before swinging the catch inboard', () => {
  const rail = { x: 3.92, y: 3.7, z: 3 };
  const waves: WaveSampler = { sample: () => ({ height: -0.4, normal: { x: 0, y: 1, z: 0 } }) };
  for (const units of [0, 8, 24, 90]) {
    const pose = netPose({ kind: 'haul', id: 1, elapsedSec: 7, soakSec: 120, units, bout: true, cooling: true });
    const p = { x: 0, y: 0, z: 0, waterY: 0 };
    for (let i = 0; i < NET_FLOATS; i++) {
      placeCork(p, i / (NET_FLOATS - 1), pose, 8, 1, rail, { x: 0, z: 0 }, 0, waves, 7);
      expect(p.y - netDepth(pose)).toBeCloseTo(rail.y);
      expect(p.x).toBeGreaterThan(rail.x);
    }
  }
});

it.each([
  { spec: brig, across: 18.62, along: 29.57, line: 69.39 },
  { spec: trader, across: 16.53, along: 26.25, line: 61.59 },
  { spec: coaster, across: 10.94, along: 17.37, line: 40.77 },
])(
  '$spec.id pays out the same seine at every quality and gathers it clear of the rail',
  ({ spec, across, along, line }) => {
    const engine = new NullEngine(),
      scene = new Scene(engine);
    const root = new TransformNode(spec.id, scene);
    const flat = { sample: () => ({ height: 0, normal: { x: 0, y: 1, z: 0 } }) };
    const net = createNetView({ spec, root }, flat, spec.crewStations);
    const camera = new FreeCamera('view', new Vector3(20, 7, 0), scene);
    const ctx = { camera, dtSec: 1 / 60, timeSec: 30, focus: root.position, reducedMotion: true, lampLevel: 1 };
    const soak = { kind: 'out', id: 1, elapsedSec: 30, readyInSec: 30, fullInSec: 90, bout: true } as const;
    const haul = { kind: 'haul', id: 1, elapsedSec: 7, soakSec: 90, units: 24, bout: true, cooling: true } as const;
    try {
      expect(netDepth(netPose(soak))).toBeCloseTo(4.6);
      for (const quality of ['low', 'medium', 'high'] as const) {
        net.update(ctx, quality, 0, soak);
        const { floats, fishCount, side } = net.inspect();
        expect(fishCount).toBe(0);
        expect(floats).toHaveLength(NET_FLOATS);
        expect(floats.every((p) => p.x * side > spec.beamM / 2)).toBe(true);
        const span = (axis: 'x' | 'z') => {
          const values = floats.map((p) => p[axis]);
          return Math.max(...values) - Math.min(...values);
        };
        expect(span('x')).toBeCloseTo(across, 2);
        expect(span('z')).toBeCloseTo(along, 2);
        const length = floats
          .slice(1)
          .reduce((sum, p, i) => sum + Math.hypot(p.x - floats[i]!.x, p.z - floats[i]!.z), 0);
        expect(length).toBeCloseTo(line, 2);
        expect(floats.at(-1)!.z - floats[0]!.z).toBeGreaterThan(spec.beamM * 0.9);
        net.update(ctx, quality, 0, haul);
        const lifted = net.inspect();
        expect(lifted.fishCount).toBe(catchFishCount(24));
        expect(lifted.floats[0]!.z).toBeCloseTo(lifted.floats.at(-1)!.z);
        expect(scene.meshes.filter((mesh) => mesh.isEnabled())).toHaveLength(3);
      }
      // Read the uploaded panel corners, excluding the lines and spray sharing this batch.
      const web = scene.getMeshByName('net knotted hemp');
      if (!(web instanceof Mesh)) throw Error('Missing web');
      const panels = web.thinInstanceGetWorldMatrices().filter((m) => m.m[15]! > 0);
      const points = panels.flatMap((m) => [0, 4, 8, 12].map((offset) => Vector3.FromArray(m.m, offset)));
      const ys = points.map((p) => p.y);
      const depth = netDepth(netPose(haul));
      expect(Math.max(...ys) - Math.min(...ys)).toBeCloseTo(depth, 4);
      const side = net.inspect().side;
      expect(points.every((p) => side * p.x > spec.beamM / 2)).toBe(true);
      const belly = bagRadius(netPose(haul), 0.71);
      expect(belly).toBeGreaterThan(2 * bagRadius(netPose(haul), 0));
      expect(Math.max(...points.map((p) => p.z)) - Math.min(...points.map((p) => p.z))).toBeGreaterThan(1.9 * belly);
      net.update(ctx, 'low', 0, { ...haul, units: 0 });
      expect(net.inspect().fishCount).toBe(0);
      net.update(ctx, 'low', 0, { kind: 'cooldown' });
      expect(scene.meshes.every((mesh) => !mesh.isEnabled())).toBe(true);
    } finally {
      net.dispose();
      scene.dispose();
      engine.dispose();
    }
  },
);

it.each([brig, trader, coaster])(
  '$id tows the pocket between two stern lines and lifts it clear of the transom',
  (spec) => {
    const engine = new NullEngine(),
      scene = new Scene(engine);
    const root = new TransformNode(spec.id, scene);
    const heightAt = (x: number, z: number, t: number) => Math.sin(x * 0.2 + t) + Math.cos(z * 0.31 - t);
    const waves = {
      heightAt,
      sample: () => {
        throw Error('expected heightAt');
      },
    };
    const net = createNetView({ spec, root }, waves, spec.crewStations);
    const camera = new FreeCamera('view', new Vector3(20, 7, 0), scene);
    const ctx = { camera, dtSec: 1 / 60, timeSec: 30, focus: root.position, reducedMotion: true, lampLevel: 0 };
    const out = {
      kind: 'out',
      towed: true,
      id: 1,
      elapsedSec: 30,
      readyInSec: 30,
      fullInSec: 90,
      bout: false,
    } as const;
    const haul = {
      kind: 'haul',
      towed: true,
      id: 1,
      elapsedSec: 7,
      soakSec: 90,
      units: 5,
      bout: false,
      cooling: true,
    } as const;
    try {
      for (const quality of ['low', 'medium', 'high'] as const) {
        net.update(ctx, quality, 0, out);
        const { floats } = net.inspect();
        expect(floats).toHaveLength(NET_FLOATS);
        const port = floats[0]!,
          starboard = floats.at(-1)!,
          tail = floats[(NET_FLOATS - 1) / 2]!;
        expect(port.x).toBeLessThan(-spec.beamM);
        expect(starboard.x).toBeCloseTo(-port.x);
        expect(tail.x).toBeCloseTo(0);
        expect(tail.z).toBeLessThan(port.z - spec.beamM * 1.8);
        for (const p of floats) {
          expect(p.y - heightAt(p.x, p.z, ctx.timeSec)).toBeCloseTo(0.09);
          expect(p.z).toBeLessThan(-spec.lengthM / 2);
        }
        const web = scene.getMeshByName('net knotted hemp');
        if (!(web instanceof Mesh)) throw Error('Missing tow web');
        const panels = web.thinInstanceGetWorldMatrices().filter((m) => m.m[15]! > 0);
        const first = panels[0]!,
          last = panels.at(-1)!;
        expect(Vector3.FromArray(first.m, 0).x).toBeCloseTo(port.x);
        expect(Vector3.FromArray(first.m, 4).z).toBeLessThan(port.z);
        const seam = Vector3.FromArray(last.m, 12);
        expect(seam.x).toBeCloseTo(0);
        expect(seam.z).toBeLessThan(port.z);
        expect(seam.y).toBeCloseTo(heightAt(seam.x, seam.z, ctx.timeSec) + 0.06);
        net.update(ctx, quality, 0, haul);
        const lifted = net.inspect();
        expect(lifted.fishCount).toEqual(catchFishCount(5));
        for (const p of lifted.floats) {
          expect(p.y - netDepth(netPose(haul))).toBeCloseTo(spec.anchors.lanternPort.y * 0.83);
          expect(p.z).toBeLessThan(-spec.lengthM / 2);
        }
        net.update(ctx, quality, 0, { kind: 'cooldown' });
        expect(scene.meshes.every((m) => !m.isEnabled())).toBe(true);
      }
      // A moving tow should not carry a school of leaping fish and their splashes.
      for (let t = 0; t < 4; t += 0.1) {
        net.update({ ...ctx, reducedMotion: false, timeSec: t }, 'high', 0, {
          ...out,
          bout: true,
          elapsedSec: 120,
          fullInSec: 0,
        });
        expect(net.inspect().fishCount).toBe(0);
      }
      const tail = () => net.inspect().floats[(NET_FLOATS - 1) / 2]!;
      net.update(ctx, 'medium', Math.PI - 0.1, out);
      root.position.set(45, 0, -17);
      net.update(ctx, 'medium', -Math.PI + 0.1, out);
      const turning = tail();
      net.update({ ...ctx, dtSec: 30 }, 'medium', -Math.PI + 0.1, out);
      const settled = tail();
      expect(turning.x).toBeLessThan(settled.x);
      expect(settled.x - 45).toBeCloseTo(-(spec.anchors.lanternPort.z - 3.09 * spec.beamM) * Math.sin(0.1));
      expect(settled.y).toBeCloseTo(heightAt(settled.x, settled.z, 30) + 0.09);
    } finally {
      net.dispose();
      scene.dispose();
      engine.dispose();
    }
  },
);
