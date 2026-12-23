import { afterEach, expect, it, vi } from 'vitest';
import { slices } from './slices';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function clock() {
  let now = 0;
  let frames = 0;
  vi.spyOn(performance, 'now').mockImplementation(() => now);
  vi.stubGlobal('requestAnimationFrame', (next: () => void) => {
    frames++;
    now += 16;
    next();
  });
  return { work: (ms: number) => (now += ms), frames: () => frames };
}

it('builds on until the slice is spent, then waits for one frame', async () => {
  const { work, frames } = clock();
  const pause = slices(new AbortController().signal);
  for (let i = 0; i < 12; i++) {
    await pause();
    work(3);
  }
  expect(frames()).toBe(3);
  await pause(true);
  expect(frames()).toBe(4);
});

it('stops a build whose visit has ended', async () => {
  clock();
  const visit = new AbortController();
  const pause = slices(visit.signal);
  visit.abort();
  await expect(pause(true)).rejects.toThrow();
});
