import { expect, it, vi } from 'vitest';
import { loadLater, onDemand, twice } from './later';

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

it('asks for a part again after a pause that grows, and only once at a time', async () => {
  let ms = 0;
  const load = vi.fn(() => Promise.reject(Error('offline')));
  const wanted = onDemand(load, () => ms);
  const settle = () => new Promise((resolve) => setTimeout(resolve));
  expect([wanted(), wanted()]).toEqual([false, false]);
  await settle();
  wanted();
  expect(load).toHaveBeenCalledTimes(1);
  ms = 5000;
  wanted();
  await settle();
  ms = 10_000;
  wanted();
  expect(load).toHaveBeenCalledTimes(2);
  ms = 15_000;
  load.mockImplementation(() => Promise.resolve() as never);
  wanted();
  await settle();
  expect(wanted()).toBe(true);
  expect(load).toHaveBeenCalledTimes(3);
});
