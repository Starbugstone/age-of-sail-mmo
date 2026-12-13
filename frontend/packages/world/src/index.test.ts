import { expect, it, vi } from 'vitest';
import type { Scene } from '@babylonjs/core/scene';
import type { FrameContext } from '@aos/contracts';
import { viewDistance } from './distance';
import { createWorld } from './index';
import type { createScatter } from './scatter';

// One land tile centred at (1250, 1750), just inside the 1× view when facing north.
vi.mock('./region', () => ({
  loadRegion: () => ({
    field: {
      bounds: { minX: 0, minZ: 0 },
      region: { chunkSize: 500 },
      columns: 3,
      rows: 4,
      tileMax: new Float32Array(12).fill(-10).fill(10, 11),
    },
  }),
}));
const add = vi.fn();
const select = vi.fn<Awaited<ReturnType<typeof createScatter>>['select']>();
vi.mock('./terrain', () => ({
  createTerrain: () => ({
    lods: Array.from({ length: 3 }, () => ({ add, apply: vi.fn() })),
    surface: {},
    shadeOlives: vi.fn(),
  }),
}));
vi.mock('./scatter', () => ({
  createScatter: () => ({
    materials: [],
    batches: [],
    canopy: { setSway: vi.fn() },
    paintTalus: vi.fn(),
    select,
    finish: vi.fn(),
  }),
}));
vi.mock('./harbours', () => ({ createHarbours: () => ({ materials: [], reflections: [], update: vi.fn() }) }));
vi.mock('./landLight', () => ({ createLandLight: () => ({ attach: vi.fn(), setQuality: vi.fn() }) }));
vi.mock('./sceneryRange', () => ({ sceneryRange: () => ({ attach: vi.fn(), update: vi.fn() }) }));

it('keeps terrain and scatter ready for 1× after turning at 5× without refilling on zoom', async () => {
  const scene = { getEngine: () => ({ getAspectRatio: () => 16 / 9 }) } as unknown as Scene;
  const world = await createWorld(scene, { regionId: 'test', quality: 'high', assetBaseUrl: '' });
  const camera = { position: { x: 45, z: 15 }, fov: 0.8 };
  const look = (x: number, z: number) => world.update({ camera, focus: { x, z } } as FrameContext);
  look(7, 15);
  expect(add).not.toHaveBeenCalled();
  camera.fov = 2 * Math.atan(Math.tan(0.4) / 5);
  look(45, 53);
  expect(add).toHaveBeenCalledTimes(1);
  const view = select.mock.calls[0]![4];
  expect(Number.isFinite(viewDistance(1250, 1750, view))).toBe(true);
  camera.fov = 0.8;
  look(45, 53);
  expect(add).toHaveBeenCalledTimes(1);
  expect(select).toHaveBeenCalledTimes(1);
});
