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

it.each(['animated', 'static'] as const)('keeps %s wind trails in world space during a yaw orbit', (mode) => {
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

    const update = (timeSec: number, fromRad = Math.PI / 2) => {
      camera.getViewMatrix(true);
      camera.getProjectionMatrix(true);
      camera.getTransformationMatrix();
      assist.update({ timeSec, dtSec: 0.1, camera, focus }, { speedMs: 8, fromRad }, mode, 'high', 0, breeze);
      return Array.from({ length: mesh.thinInstanceCount }, (_, index) => {
        const offset = index * 16;
        return {
          id: data[offset + 3],
          seed: data[offset + 9],
          phase: data[offset + 1]!,
          direction: [data[offset + 8], data[offset + 10]],
          x: data[offset + 12]!,
          y: data[offset + 13]!,
          z: data[offset + 14]!,
        };
      });
    };

    const before = update(100);
    camera.alpha += 0.35;
    const after = update(100.1, mode === 'static' ? 0 : Math.PI / 2);
    const retained = after.flatMap((next) => {
      // The tint identifies a pool slot. A different seed means the off-screen slot was reborn.
      const first = before.find((row) => row.id === next.id && row.seed === next.seed);
      if (!first || (mode === 'animated' && next.phase <= first.phase)) return [];
      return [{ first, next }];
    });
    expect(retained.length).toBeGreaterThanOrEqual(2);
    for (const { first, next } of retained) {
      expect(next.x - first.x).toBeCloseTo(0, 3);
      expect(next.y - first.y).toBeCloseTo(0, 3);
      expect(next.z - first.z).toBeCloseTo(0, 3);
      expect(next.direction).toEqual(first.direction);
    }
    assist.dispose();
  } finally {
    buffer.mockRestore();
    engine.dispose();
  }
});
