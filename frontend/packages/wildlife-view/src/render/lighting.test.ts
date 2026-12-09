import { describe, expect, it } from 'vitest';
import { KEY_RISEN_Y, KEY_SET_Y, keyReach, keyShade } from './lighting';

/** The lab's key light at an hour: `solarDirection`, the moon and their blend from @aos/ocean's sky.ts. */
function labKeyTravel(hour: number): [number, number, number] {
  const unit = (x: number, y: number, z: number) => {
    const l = Math.hypot(x, y, z);
    return [x / l, y / l, z / l] as const;
  };
  const phase = hour >= 6 && hour <= 19 ? (Math.PI * (hour - 6)) / 13 : Math.PI * (1 + ((hour + 5) % 24) / 11);
  const sun = unit(Math.cos(phase), Math.sin(phase), -0.39);
  const lunar = ((hour - 23) * Math.PI) / 12;
  const moon = unit(-0.86 * Math.cos(lunar), 0.105 + 0.55 * Math.sin(lunar), -0.64);
  const day = Math.min(1, Math.max(0, (sun[1] + 0.13) / 0.16));
  const towards = unit(
    moon[0] + (sun[0] - moon[0]) * day,
    moon[1] + (sun[1] - moon[1]) * day,
    moon[2] + (sun[2] - moon[2]) * day,
  );
  return [-towards[0], -towards[1], -towards[2]];
}

/** The shader's line (KEY_SHADE_GLSL) on a lighting normal. */
function shade(n: readonly number[], key: Float32Array): [number, number, number] {
  const facing = Math.max(n[0]! * key[0]! + n[1]! * key[1]! + n[2]! * key[2]!, 0);
  return [n[0]! - key[3]! * facing * key[0]!, n[1]!, n[2]! - key[3]! * facing * key[2]!];
}
const facing = (n: readonly number[], key: Float32Array) =>
  Math.max(n[0]! * key[0]! + n[1]! * key[1]! + n[2]! * key[2]!, 0);

// Lifted lighting normals as the fragment shader has them: a back, both flanks, a belly, a quarter.
const NORMALS = [
  [0, 1, 0],
  [1, 0.55, 0],
  [-1, 0.55, 0],
  [0, 0.55, 1],
  [0, 0.1, 0],
  [0.6, 0.3, -0.7],
];

describe('key light at the horizon', () => {
  it('reaches an animal in full once risen, not at all once set, and never steps', () => {
    expect(keyReach(KEY_RISEN_Y)).toBe(1);
    expect(keyReach(0.9)).toBe(1);
    expect(keyReach(KEY_SET_Y)).toBe(0);
    expect(keyReach(-0.36)).toBe(0);
    let last = 0;
    for (let y = -0.2; y <= 0.2; y += 0.005) {
      const reach = keyReach(y);
      expect(reach).toBeGreaterThanOrEqual(last);
      expect(reach - last).toBeLessThan(0.08);
      last = reach;
    }
  });

  it('leaves daylight normals exactly as they were', () => {
    const key = new Float32Array(4);
    // Midday, the first still after dawn and the capture tool's dawn and dusk: the sun is up.
    for (const hour of [6.2, 6.4, 9, 13.5, 17, 18.6]) {
      keyShade(...labKeyTravel(hour), key);
      expect(key[3], `hour ${hour}`).toBe(0);
      for (const n of NORMALS) expect(shade(n, key)).toEqual(n);
    }
  });

  it('takes the set sun and the set moon off flanks and bellies', () => {
    const key = new Float32Array(4);
    // 19:36 is the calm still that showed the glow; the moon rises at about 22:15.
    for (const hour of [19.3, 19.6, 20.5, 21.5]) {
      keyShade(...labKeyTravel(hour), key);
      expect(key[1], `hour ${hour}`).toBeLessThan(KEY_SET_Y);
      for (const n of NORMALS) {
        const shaded = shade(n, key);
        expect(facing(shaded, key)).toBeCloseTo(0, 6);
        // The sky light reads only the normal's height.
        expect(shaded[1]).toBe(n[1]);
      }
    }
  });

  it('keeps moonlight once the moon is up', () => {
    const key = new Float32Array(4);
    for (const hour of [23, 1, 3]) {
      keyShade(...labKeyTravel(hour), key);
      expect(key[3], `hour ${hour}`).toBe(0);
    }
  });

  it('scales the key light by its reach through the horizon and nothing else', () => {
    const key = new Float32Array(4);
    for (const y of [-0.06, -0.02, 0, 0.02]) {
      const level = Math.sqrt(1 - y * y);
      keyShade(-0.6 * level, -y, 0.8 * level, key);
      for (const n of NORMALS) {
        const shaded = shade(n, key);
        expect(facing(shaded, key)).toBeCloseTo(keyReach(y) * facing(n, key), 6);
        expect(shaded[1]).toBe(n[1]);
      }
    }
  });

  it('copes with a light that has no direction', () => {
    const key = new Float32Array([9, 9, 9, 9]);
    keyShade(0, 0, 0, key);
    expect([...key]).toEqual([0, 1, 0, 0]);
  });
});
