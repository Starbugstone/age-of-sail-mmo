import { ArcRotateCamera } from '@babylonjs/core/Cameras/arcRotateCamera';
import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { Scene } from '@babylonjs/core/scene';
import type { WeatherState } from '@aos/contracts';
import { expect, it, vi } from 'vitest';
import { createWindAssist } from './windAssist';

const breeze = {
  cloudCover: 0.47,
  overcast: 0.08,
  precipitation: 0,
  visibilityM: 12500,
  significantHeightM: 2.12,
  swellToRad: 1.15,
  peakPeriodSec: 6.2,
  windSeaFraction: 0.43,
  breaking: 0.32,
} satisfies WeatherState;

it.each(['animated', 'static'] as const)('keeps %s ribbons in world space as the camera and ship move', (mode) => {
  const engine = new NullEngine();
  const scene = new Scene(engine);
  const buffer = vi.spyOn(Mesh.prototype, 'thinInstanceSetBuffer');
  try {
    const focus = new Vector3(12, 16, -340);
    const camera = new ArcRotateCamera('orbit', 0, 1.32, 125, focus, scene);
    const assist = createWindAssist(scene);
    const mesh = scene.getMeshByName('Wind trails');
    if (!(mesh instanceof Mesh)) throw new Error('Wind trail mesh missing');
    const data = buffer.mock.calls.find(([attribute]) => attribute === 'matrix')?.[1];
    if (!(data instanceof Float32Array)) throw new Error('Wind trail instance buffer missing');

    const update = (timeSec: number, speedMs = 8, fromRad = Math.PI / 2) => {
      camera.getViewMatrix(true);
      camera.getProjectionMatrix(true);
      camera.getTransformationMatrix();
      assist.update({ timeSec, dtSec: 0.1, camera, focus }, { speedMs, fromRad }, mode, 'high', 0, breeze);
      return Array.from({ length: mesh.thinInstanceCount }, (_, index) => {
        const offset = index * 16;
        return {
          id: data[offset + 3],
          seed: data[offset + 9],
          phase: data[offset + 1]!,
          halfWidthM: data[offset + 6]!,
          direction: [data[offset + 8], data[offset + 10]],
          x: data[offset + 12]!,
          y: data[offset + 13]!,
          z: data[offset + 14]!,
        };
      });
    };

    const before = update(100);
    camera.alpha += 0.35;
    focus.x += 8;
    camera.target.copyFrom(focus);
    const movedCamera = update(100);
    // The tint identifies a pool slot. A different seed means the slot was reborn.
    const onBothFrames = (a: typeof before, b: typeof before) =>
      a.flatMap((first) => {
        const next = b.find((row) => row.id === first.id && row.seed === first.seed);
        return next ? [{ first, next }] : [];
      });
    const retained = onBothFrames(before, movedCamera);
    expect(retained.length).toBeGreaterThanOrEqual(2);
    for (const { first, next } of retained) expect(next).toEqual(first);

    const gustSpeed = 8 * 1.15;
    const stepped = onBothFrames(movedCamera, update(100.25, gustSpeed, mode === 'static' ? 0 : Math.PI / 2));
    expect(stepped.length).toBeGreaterThanOrEqual(2);
    for (const { first, next } of stepped) {
      if (mode === 'static') expect(next).toEqual(first);
      else {
        expect(next.x - first.x).toBeCloseTo(-gustSpeed * 0.25, 4);
        expect(next.y).toBe(first.y);
        expect(next.z).toBe(first.z);
        expect(next.halfWidthM).toBe(first.halfWidthM);
        expect(next.phase).toBeGreaterThan(first.phase);
      }
    }
    assist.dispose();
  } finally {
    buffer.mockRestore();
    engine.dispose();
  }
});
