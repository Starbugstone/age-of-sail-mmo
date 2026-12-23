import type { Scene } from '@babylonjs/core/scene';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { closeEngine } from './closeEngine';

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

function harbour(table?: { ready: boolean }) {
  const dispose = vi.fn();
  const environmentBRDFTexture = table && { isReady: () => table.ready };
  return { dispose, scene: { environmentBRDFTexture, getEngine: () => ({ dispose }) } as unknown as Scene };
}

it('waits for the light table that Babylon is still unpacking', () => {
  const table = { ready: false };
  const { scene, dispose } = harbour(table);
  closeEngine(scene);
  vi.advanceTimersByTime(400);
  expect(dispose).not.toHaveBeenCalled();
  table.ready = true;
  vi.advanceTimersByTime(100);
  expect(dispose).toHaveBeenCalledOnce();
});

it('closes at once without a model, and in the end without the table', () => {
  const empty = harbour();
  closeEngine(empty.scene);
  expect(empty.dispose).toHaveBeenCalledOnce();
  const lost = harbour({ ready: false });
  closeEngine(lost.scene);
  vi.advanceTimersByTime(6000);
  expect(lost.dispose).toHaveBeenCalledOnce();
});
