import { expect, it } from 'vitest';
import { timberLight } from './canvasMaterial';

it('keeps full daylight on timber and fades to a bounded moonlit floor through storm and twilight', () => {
  expect(timberLight(0)).toBe(1);
  expect(timberLight(-1)).toBe(1);
  expect(timberLight(0.74)).toBeLessThan(0.35);
  expect(timberLight(1)).toBeGreaterThan(0.1);
  expect(timberLight(2)).toBe(timberLight(1));
  for (let i = 1; i <= 100; i++) {
    expect(timberLight(i / 100)).toBeLessThan(timberLight((i - 1) / 100));
  }
});
