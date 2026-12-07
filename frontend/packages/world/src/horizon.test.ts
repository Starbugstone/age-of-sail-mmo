import { describe, expect, it } from 'vitest';
import { horizonVisibility } from './horizon';

describe('distant range in haze', () => {
  // Optical depth = ridge distance × fog density; the environment sets density to 1.53 / visibility.
  const depth = (visibilityM: number) => (6000 * 1.53) / visibilityM;

  it('stands clear in fair weather and is gone inside a storm', () => {
    expect(horizonVisibility(depth(14500))).toBe(1);
    expect(horizonVisibility(depth(12500))).toBe(1);
    expect(horizonVisibility(depth(1500))).toBe(0);
  });

  it('fades monotonically as visibility closes in', () => {
    let previous = 1;
    for (let visibility = 14000; visibility >= 1500; visibility -= 500) {
      const seen = horizonVisibility(depth(visibility));
      expect(seen).toBeLessThanOrEqual(previous);
      expect(seen).toBeGreaterThanOrEqual(0);
      previous = seen;
    }
    const rough = horizonVisibility(depth(5400));
    expect(rough).toBeGreaterThan(0);
    expect(rough).toBeLessThan(0.4);
  });
});
