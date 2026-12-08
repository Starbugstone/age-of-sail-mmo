import { WILDLIFE_BUDGETS } from '@aos/contracts';
import { expect, it } from 'vitest';
import { DrawPlan, LEVEL_FULL, LEVEL_IMPOSTOR, LEVEL_SIMPLE, levelFor } from './render/budget';

it.each([
  [
    'low',
    [
      [0, LEVEL_IMPOSTOR],
      [800, LEVEL_IMPOSTOR],
      [801, -1],
    ],
  ],
  [
    'medium',
    [
      [0, LEVEL_SIMPLE],
      [160, LEVEL_SIMPLE],
      [160.01, LEVEL_IMPOSTOR],
      [1500, LEVEL_IMPOSTOR],
      [1501, -1],
    ],
  ],
  [
    'high',
    [
      [0, LEVEL_FULL],
      [80, LEVEL_FULL],
      [80.01, LEVEL_SIMPLE],
      [320, LEVEL_SIMPLE],
      [320.01, LEVEL_IMPOSTOR],
      [2500, LEVEL_IMPOSTOR],
      [2501, -1],
    ],
  ],
] as const)('uses the %s land bands and keeps a herd within the shared caps', (preset, boundaries) => {
  const budget = WILDLIFE_BUDGETS[preset];
  for (const [distance, expected] of boundaries) {
    expect(levelFor(budget, 'land', distance)).toBe(expected);
  }

  const plan = new DrawPlan(budget.animals + 1, 1);
  for (let slot = 0; slot < plan.capacity; slot++) {
    const distance = slot % 2 === 0 ? 50 : 350;
    plan.add(0, 0, slot, distance, 1, levelFor(budget, 'land', distance));
  }
  plan.resolve(budget, false);
  expect(plan.kept).toBe(budget.animals);
  expect(plan.drawCalls).toBe(preset === 'low' ? 1 : 2);
  expect(plan.drawCalls).toBeLessThanOrEqual(budget.drawCalls);
});
