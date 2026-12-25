import { expect, it } from 'vitest';
import type { ShipRowing } from '@aos/contracts';
import { handOrder, restsAtQuay } from './recovery';

const oars = (phase: ShipRowing['phase']) => ({ rowing: { phase } as ShipRowing });

it('stops the oars with one press, also while the crew turns her before they pull', () => {
  expect(handOrder(oars('rowing'), true, true).row).toBe(false);
  expect(handOrder(oars('stowed'), true, true).row).toBe(false);
  expect(handOrder(oars('rowing'), false, true).row).toBe(false);
  expect(handOrder(oars('stowed'), false, true).row).toBe(true);
});

it('keeps the course under the captain’s own trim, and ends a row clear that has none', () => {
  expect(handOrder(oars('rowing'), true, true).endsCourse).toBe(false);
  expect(handOrder(oars('rowing'), true, false).endsCourse).toBe(true);
  expect(handOrder(oars('stowed'), false, true).endsCourse).toBe(false);
});

it('does not call her aground where she lies made fast, but once she presses on', () => {
  const quay = { x: 10, z: 20 };
  const moored = { pos: { ...quay }, sails: 'furled' as const };
  expect(restsAtQuay(moored, quay)).toBe(true);
  expect(restsAtQuay(moored, undefined)).toBe(false);
  expect(restsAtQuay({ ...moored, sails: 'full' }, quay)).toBe(false);
  expect(restsAtQuay({ ...moored, pos: { x: 14, z: 20 } }, quay)).toBe(false);
});
