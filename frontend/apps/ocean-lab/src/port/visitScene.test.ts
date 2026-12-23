import type { Scene } from '@babylonjs/core/scene';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { closeVisit, prepareShaders } from './visitScene';

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

function harbour(ready: boolean) {
  const table = { ready };
  const dispose = vi.fn();
  const scene = { environmentBRDFTexture: { isReady: () => table.ready }, getEngine: () => ({ dispose }) };
  return { table, dispose, scene: scene as unknown as Scene };
}

it('waits for the light table that Babylon is still unpacking', () => {
  const { scene, table, dispose } = harbour(false);
  closeVisit(scene);
  vi.advanceTimersByTime(400);
  expect(dispose).not.toHaveBeenCalled();
  table.ready = true;
  vi.advanceTimersByTime(100);
  expect(dispose).toHaveBeenCalledOnce();
});

it('closes at once with the table made, and in the end without it', () => {
  const made = harbour(true);
  closeVisit(made.scene);
  expect(made.dispose).toHaveBeenCalledOnce();
  const lost = harbour(false);
  closeVisit(lost.scene);
  vi.advanceTimersByTime(6000);
  expect(lost.dispose).toHaveBeenCalledOnce();
});

it('asks for the shaders of standing models only, letting frames through', async () => {
  const mesh = (enabled = true, gone = false) => ({
    isEnabled: () => enabled,
    isDisposed: () => gone,
    isReady: vi.fn(() => false),
  });
  const wall = mesh(),
    hidden = mesh(false),
    left = mesh(true, true);
  const pause = vi.fn(() => Promise.resolve());
  await prepareShaders({ meshes: [wall, hidden, left] as unknown as Scene['meshes'] }, pause);
  expect(wall.isReady).toHaveBeenCalledTimes(2);
  expect(wall.isReady).toHaveBeenCalledWith(true);
  expect(hidden.isReady).not.toHaveBeenCalled();
  expect(left.isReady).not.toHaveBeenCalled();
  expect(pause).toHaveBeenCalledTimes(8);
});
