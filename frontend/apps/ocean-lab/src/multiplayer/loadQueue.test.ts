import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createLoadQueue } from './loadQueue';

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

const jobs = (names: string) => {
  const begun: string[] = [];
  const done = new Map<string, () => void>();
  const failed = new Map<string, () => void>();
  const run = createLoadQueue(2, 8000);
  for (const name of names)
    run(() => {
      begun.push(name);
      return new Promise((resolve, reject) => {
        done.set(name, resolve);
        failed.set(name, () => reject(Error(name)));
      });
    });
  return { begun, done, failed };
};

it('loads two at a time, in order, and goes on after a failure', async () => {
  const { begun, done, failed } = jobs('abcd');
  expect(begun).toEqual(['a', 'b']);
  failed.get('b')!();
  await vi.advanceTimersByTimeAsync(0);
  expect(begun).toEqual(['a', 'b', 'c']);
  done.get('a')!();
  await vi.advanceTimersByTimeAsync(0);
  expect(begun).toEqual(['a', 'b', 'c', 'd']);
});

it('is not held up by loads that never end, and counts a late one once', async () => {
  const { begun, done } = jobs('abcdef');
  await vi.advanceTimersByTimeAsync(8000);
  expect(begun).toEqual(['a', 'b', 'c', 'd']);
  done.get('a')!();
  await vi.advanceTimersByTimeAsync(0);
  expect(begun).toEqual(['a', 'b', 'c', 'd']);
  done.get('c')!();
  await vi.advanceTimersByTimeAsync(0);
  expect(begun).toEqual(['a', 'b', 'c', 'd', 'e']);
});
