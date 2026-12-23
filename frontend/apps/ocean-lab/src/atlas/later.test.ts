import { expect, it, vi } from 'vitest';
import { loadLater } from './later';

vi.mock('./chart', () => ({ prepareChart: vi.fn() }));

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
