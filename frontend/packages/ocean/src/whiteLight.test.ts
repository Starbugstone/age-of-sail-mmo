import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { describe, expect, it } from 'vitest';
import { moonRisen, whiteLight } from './whiteLight';

const night = new Vector3(0.05, 0.08, 0.13);
const at = (day: number, dusk: number, overcast: number, moonlight: number) =>
  whiteLight(day, dusk, overcast, night, moonlight, new Vector3());
const sum = (c: Vector3) => c.x + c.y + c.z;

describe('the light on foam, spray and smoke', () => {
  it('is near white at noon and warm at a low sun', () => {
    const noon = at(1, 0, 0, 1),
      evening = at(1, 1, 0, 1);
    expect(noon.asArray()).toEqual([0.9, 0.94, 0.93]);
    expect(evening.x).toBeGreaterThan(evening.y);
    expect(evening.y).toBeGreaterThan(evening.z);
  });
  it('follows the moon at night and nearly goes out without one', () => {
    const moonless = at(0, 0, 0, 0),
      full = at(0, 0, 0, 1);
    expect(sum(full)).toBeGreaterThan(2.5 * sum(moonless));
    expect(sum(full)).toBeLessThan(0.5 * sum(at(1, 0, 0, 1)));
    expect(full.z).toBeGreaterThan(full.x);
    expect(sum(at(0, 0, 0, 0.5))).toBeCloseTo((sum(full) + sum(moonless)) / 2, 9);
  });
  it('ignores the moon by day and never jumps between night and day', () => {
    expect(at(1, 0.4, 0.2, 0).asArray()).toEqual(at(1, 0.4, 0.2, 1).asArray());
    let last = at(0, 0, 0.3, 0.6);
    for (let day = 0.01; day <= 1; day += 0.01) {
      const next = at(day, day, 0.3, 0.6);
      expect(Math.abs(next.y - last.y)).toBeLessThan(0.02);
      last = next;
    }
  });
  it('is dimmer under a closed sky', () => expect(sum(at(1, 0, 1, 0))).toBeLessThan(0.8 * sum(at(1, 0, 0, 0))));
  it('has no moonlight from a moon below the horizon', () => {
    expect(moonRisen(-0.1)).toBe(0);
    expect(moonRisen(0.5)).toBe(1);
    expect(moonRisen(0.1)).toBeGreaterThan(moonRisen(0.02));
  });
});
