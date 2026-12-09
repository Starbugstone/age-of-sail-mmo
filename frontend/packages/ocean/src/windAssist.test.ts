import { ArcRotateCamera } from '@babylonjs/core/Cameras/arcRotateCamera';
import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { Scene } from '@babylonjs/core/scene';
import type { QualityPreset, WeatherState, WindAssistMode } from '@aos/contracts';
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

function windFixture(mode: WindAssistMode) {
  const engine = new NullEngine();
  const scene = new Scene(engine);
  const buffer = vi.spyOn(Mesh.prototype, 'thinInstanceSetBuffer');
  const focus = new Vector3(12, 16, -340);
  const camera = new ArcRotateCamera('orbit', 0, 1.32, 125, focus, scene);
  const assist = createWindAssist(scene);
  const data = buffer.mock.calls.find(([attribute]) => attribute === 'matrix')?.[1];
  buffer.mockRestore();
  const mesh = scene.getMeshByName('Wind trails');
  if (!(mesh instanceof Mesh) || !(data instanceof Float32Array)) throw new Error('Wind trail instance buffer missing');

  return {
    camera,
    focus,
    update(timeSec: number, speedMs = 8, fromRad = Math.PI / 2, quality: QualityPreset = 'high') {
      camera.getViewMatrix(true);
      camera.getProjectionMatrix(true);
      camera.getTransformationMatrix();
      assist.update({ timeSec, dtSec: 1 / 30, camera, focus }, { speedMs, fromRad }, mode, quality, 0, breeze);
      return Array.from({ length: mesh.thinInstanceCount }, (_, index) => {
        const offset = index * 16;
        return {
          id: data[offset + 3],
          seed: data[offset + 9],
          phase: data[offset + 1]!,
          lengthM: data[offset]!,
          halfWidthM: data[offset + 6]!,
          direction: [data[offset + 8], data[offset + 10]],
          x: data[offset + 12]!,
          y: data[offset + 13]!,
          z: data[offset + 14]!,
        };
      });
    },
    dispose() {
      assist.dispose();
      engine.dispose();
    },
  };
}

it.each(['animated', 'static'] as const)('keeps %s ribbons in world space as the camera and ship move', (mode) => {
  const { update, focus, camera, dispose } = windFixture(mode);
  try {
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
  } finally {
    dispose();
  }
});

it('keeps admitted ribbons through their fade and starts replacements at zero phase', () => {
  const { update, focus, camera, dispose } = windFixture('animated');
  try {
    const initial = update(100);
    expect(initial.length).toBeGreaterThanOrEqual(3);
    let active = initial;
    let retired = 0;
    let admitted = 0;
    const sameTrail = (a: (typeof active)[number], b: (typeof active)[number]) => a.id === b.id && a.seed === b.seed;
    for (let frame = 1; frame <= 105; frame++) {
      focus.z += (10 * 1852) / 3600 / 30;
      camera.target.copyFrom(focus);
      const next = update(100 + frame / 30, 6.69, Math.PI / 2, frame < 24 ? 'high' : 'low');
      for (const trail of active.filter((trail) => !next.some((row) => sameTrail(row, trail)))) {
        // Even the shortest lifetime advances by less than .013 in one frame.
        expect(trail.phase).toBeGreaterThan(0.986);
        retired++;
      }
      for (const trail of next.filter((trail) => !active.some((row) => sameTrail(row, trail)))) {
        expect(trail.phase).toBe(0);
        admitted++;
      }
      active = next;
    }
    expect(retired).toBeGreaterThan(2);
    expect(admitted).toBeGreaterThan(2);
    expect(active.length).toBeLessThanOrEqual(5);
  } finally {
    dispose();
  }
});

it('refills draw slots vacated by a half orbit without jumping newcomers into mid-life', () => {
  const { update, camera, dispose } = windFixture('animated');
  try {
    const before = update(100);
    camera.alpha += Math.PI;
    const after = update(100 + 1 / 30);
    const entered = after.filter((next) => !before.some((old) => old.id === next.id && old.seed === next.seed));
    expect(after).toHaveLength(6);
    expect(entered.length).toBeGreaterThan(0);
    expect(entered.every((trail) => trail.phase === 0)).toBe(true);
  } finally {
    dispose();
  }
});

it('gives tactical spawns a larger physical width and length', () => {
  const near = windFixture('static');
  const tactical = windFixture('static');
  try {
    const close = near.update(100);
    tactical.camera.radius = 650;
    const distant = tactical.update(100);
    expect(distant).toHaveLength(5);
    expect(Math.max(...close.map(({ halfWidthM }) => halfWidthM))).toBeLessThan(0.7);
    expect(Math.min(...distant.map(({ halfWidthM }) => halfWidthM))).toBeGreaterThan(0.7);
    expect(Math.min(...distant.map(({ lengthM }) => lengthM))).toBeGreaterThan(60);
  } finally {
    near.dispose();
    tactical.dispose();
  }
});
