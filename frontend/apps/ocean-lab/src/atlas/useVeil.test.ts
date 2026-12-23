import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { useVeil } from './useVeil';

const motion = (reduced: boolean) => vi.stubGlobal('matchMedia', () => ({ matches: reduced }));
beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal('requestAnimationFrame', (run: () => void) => setTimeout(run, 16));
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it('closes with the tap and lifts only once the next scene has drawn', async () => {
  motion(false);
  const veil = useVeil();
  let shown!: () => void;
  const change = vi.fn(() => new Promise<void>((resolve) => (shown = resolve)));
  void veil.across(change);
  expect(veil.drawn.value).toBe(true);
  expect(change).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(1500);
  expect(change).toHaveBeenCalledOnce();
  expect(veil.drawn.value).toBe(true);
  shown();
  await vi.advanceTimersByTimeAsync(40);
  expect(veil.drawn.value).toBe(false);
});

it('lifts by itself when a scene never reports', async () => {
  motion(false);
  const veil = useVeil();
  void veil.across(() => new Promise(() => undefined));
  await vi.advanceTimersByTimeAsync(6500);
  expect(veil.drawn.value).toBe(false);
});

it('changes the scene without a dip under reduced motion', async () => {
  motion(true);
  const veil = useVeil();
  const change = vi.fn();
  await veil.across(change);
  expect(change).toHaveBeenCalledOnce();
  expect(veil.drawn.value).toBe(false);
});
