import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { inTime, useVeil } from './useVeil';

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

it.each([false, true])(
  'gives up on a file that never comes, and the next try works (reduced motion %s)',
  async (reduced) => {
    motion(reduced);
    const veil = useVeil();
    const change = vi.fn();
    const failed = vi.fn();
    void veil.across(change, new Promise(() => undefined)).catch(failed);
    await vi.advanceTimersByTimeAsync(6500);
    expect(failed).toHaveBeenCalledOnce();
    expect(change).not.toHaveBeenCalled();
    expect(veil.drawn.value).toBe(false);
    void veil.across(change, Promise.resolve());
    await vi.advanceTimersByTimeAsync(500);
    expect(change).toHaveBeenCalledOnce();
    expect(veil.drawn.value).toBe(false);
  },
);

it('shares one limit between the file and the scene', async () => {
  motion(false);
  const veil = useVeil();
  void veil.across(() => new Promise(() => undefined), new Promise((resolve) => setTimeout(resolve, 4000)));
  await vi.advanceTimersByTimeAsync(6500);
  expect(veil.drawn.value).toBe(false);
});

it('takes a town that came while the page was frozen', async () => {
  motion(false);
  const veil = useVeil();
  const [change, failed] = [vi.fn(), vi.fn()];
  let come!: () => void;
  void veil.across(change, new Promise<void>((resolve) => (come = resolve))).catch(failed);
  // After a long task every timer that was due runs first, and only then what the network brought.
  vi.advanceTimersByTime(9500);
  await vi.advanceTimersByTimeAsync(0);
  come();
  await vi.advanceTimersByTimeAsync(200);
  expect(failed).not.toHaveBeenCalled();
  expect(change).toHaveBeenCalledOnce();
  expect(veil.drawn.value).toBe(false);
});

it('lifts at once when the file fails', async () => {
  motion(false);
  const veil = useVeil();
  const failed = vi.fn();
  void veil.across(vi.fn(), Promise.reject(Error('gone'))).catch(failed);
  await vi.advanceTimersByTimeAsync(50);
  expect(failed).toHaveBeenCalledOnce();
  expect(veil.drawn.value).toBe(false);
  await expect(inTime(Promise.resolve(7))).resolves.toBe(7);
});

it('changes the scene without a dip under reduced motion', async () => {
  motion(true);
  const veil = useVeil();
  const change = vi.fn();
  await veil.across(change);
  expect(change).toHaveBeenCalledOnce();
  expect(veil.drawn.value).toBe(false);
});
