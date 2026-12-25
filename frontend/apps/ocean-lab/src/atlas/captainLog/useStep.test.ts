import { nextTick, shallowReactive } from 'vue';
import { expect, it, vi } from 'vitest';
import { reading } from '../readingFixture';
import * as guide from './logGuide';
import { emptyLog, goals } from './logRules';
import { useStep } from './useStep';

it('writes the step once a second and on a change of cargo, not with every reading', async () => {
  const next = vi.spyOn(guide, 'nextStep');
  const goal = goals.find((g) => g.id === 'first-profit')!;
  const now = shallowReactive({ goal, log: emptyLog(), ship: reading({ utcMs: 0 }) });
  useStep(now);
  const report = async (utcMs: number, laden = false) => {
    now.ship = reading({ utcMs, laden });
    await nextTick();
  };
  next.mockClear();
  for (const ms of [200, 400, 600, 800]) await report(ms);
  expect(next).toHaveBeenCalledTimes(0);
  await report(900, true);
  expect(next).toHaveBeenCalledTimes(1);
  await report(1900, true);
  expect(next).toHaveBeenCalledTimes(2);
});
