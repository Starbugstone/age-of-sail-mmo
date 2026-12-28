import { nextTick, shallowReactive, shallowRef } from 'vue';
import { expect, it, vi } from 'vitest';
import { reading } from '../readingFixture';
import { emptyLog, goals } from './logRules';
import type { CargoPlan } from '../cargoPlan';
import { towns } from '../directory';
import { goalPursuit } from './pursuit';
import { useChartStep, useStep } from './useStep';

it('writes the step once a second and on a change of cargo, not with every reading', async () => {
  const goal = goals.find((g) => g.id === 'first-profit')!;
  const pursuit = goalPursuit(goal, emptyLog(), false);
  const next = vi.spyOn(pursuit, 'step');
  const now = shallowReactive({ pursuit, ship: reading({ utcMs: 0 }) });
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

it('moves the chart’s mark with the cargo and its buyer, while the ship lies still', async () => {
  const goal = goalPursuit(
    goals.find((g) => g.id === 'first-profit')!,
    emptyLog(),
    false,
  );
  const chioggia = towns.find((t) => t.name === 'Chioggia')!;
  const now = shallowReactive({ goal, ship: reading({ range: 9000 }) });
  const plan = shallowRef<CargoPlan>();
  const step = useChartStep(now, shallowRef({ x: 0, z: 0 }), plan);
  expect(step.value?.text).toContain('Buy a cargo');
  now.ship = { ...now.ship, laden: true };
  await nextTick();
  expect(step.value?.text).toContain('Cargo aboard.');
  plan.value = { good: 'salt', port: chioggia.id };
  await nextTick();
  expect(step.value?.place?.name).toBe('Chioggia');
});
