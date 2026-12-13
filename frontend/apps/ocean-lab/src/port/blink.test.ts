import { expect, it } from 'vitest';
import { blinkAt } from './blink';

it('closes briskly, holds contact and settles more slowly on irregular beats', () => {
  expect(blinkAt(0)).toBe(0);
  expect(blinkAt(2.445)).toBeCloseTo(0.5);
  expect(blinkAt(2.49)).toBeCloseTo(1);
  expect(blinkAt(2.53)).toBe(1);
  expect(blinkAt(2.6175)).toBeCloseTo(0.5);
  expect(blinkAt(2.7)).toBe(0);
  expect(blinkAt(6.2)).toBe(1);
  expect(blinkAt(9.9)).toBe(0);
  expect(blinkAt(11.55)).toBe(1);
  expect(blinkAt(26.4 + 2.5)).toBe(1);
});
