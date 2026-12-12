import { expect, it } from 'vitest';
import { foundering, recoil, shock } from './battleStaging';

it('settles below the waves once and bounds impact motion', () => {
  let last = 0;
  for (let t = -1; t <= 9; t += 0.05) {
    const pose = foundering(t);
    expect(pose.depth).toBeGreaterThanOrEqual(last);
    expect(Math.abs(recoil(t, 1.4))).toBeLessThan(0.16);
    last = pose.depth;
    expect(Math.abs(shock(t))).toBeLessThan(1);
  }
  expect(foundering(-1).depth).toBe(0);
  expect(last).toBe(34);
  expect(recoil(5, 1)).toBe(0);
});
