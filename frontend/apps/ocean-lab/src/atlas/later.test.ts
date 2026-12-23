import { expect, it, vi } from 'vitest';
import { loadLater, twice } from './later';

it('fetches one part at a time between frames, and goes on after a failure', async () => {
  const order: string[] = [];
  const part = (name: string, fails = false) =>
    vi.fn(async () => {
      order.push(name);
      await Promise.resolve();
      order.push(name + ' done');
      if (fails) throw new Error('offline');
    });
  await loadLater([part('chart', true), part('town')], async () => void order.push('idle'));
  expect(order).toEqual(['idle', 'chart', 'chart done', 'idle', 'town', 'town done']);
});

it('asks twice for a file, no more', async () => {
  const load = vi.fn().mockRejectedValueOnce(Error('offline')).mockResolvedValueOnce('town');
  await expect(twice(load, 0)).resolves.toBe('town');
  const gone = vi.fn().mockRejectedValue(Error('gone'));
  await expect(twice(gone, 0)).rejects.toThrow('gone');
  expect(gone).toHaveBeenCalledTimes(2);
});
